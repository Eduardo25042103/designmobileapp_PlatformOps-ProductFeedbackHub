import {
  getPendingSyncTickets,
  markTicketSynced,
  mergeRemoteTicketsIntoSqlite,
  deleteLocalTicket,
  addSyncLog,
} from '../database/sqlite';
import { firestoreService } from './firestoreService';
import { ticketsApi } from '../api/ticketsApi';
import { Ticket } from '../types/ticket';

export interface HybridSyncSummary {
  success: boolean;
  pushedFirestore: number;
  pushedBackend: number;
  pulledRemote: number;
  failedCount: number;
  message: string;
}

/**
 * Sincroniza un ticket específico hacia Firestore (incluyendo imagen Base64) y hacia el Backend REST AWS.
 */
export async function syncSingleTicketHybrid(
  ticket: Ticket,
  userUid?: string
): Promise<{ firestoreOk: boolean; backendOk: boolean; updatedTicket: Ticket }> {
  const localUuid = ticket.localUuid || `tk-uuid-${ticket.id}`;
  let firestoreOk = Boolean(ticket.syncedFirestore);
  let backendOk = Boolean(ticket.syncedBackend);
  let remoteId = ticket.id;
  let numericId = ticket.numericId;
  let codigo = ticket.codigo;
  let firestoreDocId = ticket.firestoreDocId;

  // 1. Si el ticket estaba marcado para eliminar
  if (ticket.pendingAction === 'DELETE') {
    try {
      await firestoreService.deleteTicketFromFirestore(localUuid);
      if (ticket.numericId) {
        await ticketsApi.deleteTicket(String(ticket.numericId));
      }
      await deleteLocalTicket(localUuid);
      return { firestoreOk: true, backendOk: true, updatedTicket: ticket };
    } catch {
      return { firestoreOk: false, backendOk: false, updatedTicket: ticket };
    }
  }

  // 2. Sincronizar con Backend REST AWS en paralelo (si está pendiente de crear o actualizar en backend)
  if (!backendOk || ticket.pendingAction === 'CREATE' || ticket.pendingAction === 'UPDATE') {
    try {
      if (ticket.pendingAction === 'CREATE' || String(ticket.id).startsWith('local-')) {
        const createdBackend = await ticketsApi.createTicket({
          titulo: ticket.titulo,
          descripcion: ticket.descripcion,
          telefono: ticket.telefono,
          categoria: ticket.categoria,
          prioridad: ticket.prioridad,
          clienteId: ticket.clienteId,
          clienteNombre: ticket.clienteNombre,
          clientePlan: ticket.clientePlan,
        });
        if (createdBackend && createdBackend.id) {
          remoteId = String(createdBackend.id);
          numericId = createdBackend.numericId;
          codigo = createdBackend.codigo || codigo;
          backendOk = true;
        }
      } else if (ticket.pendingAction === 'UPDATE' && ticket.numericId) {
        await ticketsApi.updateTicket(String(ticket.numericId), {
          estado: ticket.estado,
          prioridad: ticket.prioridad,
          version: Math.max(1, (ticket.version || 2) - 1),
          nuevoComentario:
            ticket.comentarios && ticket.comentarios.length > 0
              ? ticket.comentarios[ticket.comentarios.length - 1].contenido
              : undefined,
        });
        backendOk = true;
      } else {
        backendOk = true;
      }
    } catch (err: any) {
      // Si el backend REST no responde o rechaza el token de Firebase, no bloqueamos Firestore
      console.warn('[Sync] Backend REST no confirmó cambio, se mantiene respaldo SQLite/Firestore:', err?.message);
    }
  }

  // 3. Sincronizar datos clave e imágenes Base64 comprimidas en Cloud Firestore (sin duplicados por localUuid)
  try {
    const ticketForFs: Ticket = {
      ...ticket,
      id: remoteId,
      numericId,
      codigo,
      localUuid,
    };
    firestoreDocId = await firestoreService.syncTicketKeyData(ticketForFs, userUid);
    firestoreOk = true;
  } catch (err: any) {
    console.warn('[Sync] Error sincronizando con Cloud Firestore:', err?.message);
    firestoreOk = false;
  }

  // 4. Actualizar estado de sincronización en SQLite local
  await markTicketSynced(localUuid, {
    remoteId,
    numericId,
    codigo,
    syncedFirestore: firestoreOk,
    syncedBackend: backendOk,
    firestoreDocId,
    pendingAction: firestoreOk ? 'NONE' : ticket.pendingAction,
  });

  return {
    firestoreOk,
    backendOk,
    updatedTicket: {
      ...ticket,
      id: remoteId,
      numericId,
      codigo,
      localUuid,
      syncedFirestore: firestoreOk,
      syncedBackend: backendOk,
      firestoreDocId,
      pendingAction: firestoreOk ? 'NONE' : ticket.pendingAction,
    },
  };
}

export const syncService = {
  /**
   * Ejecuta sincronización híbrida completa:
   * 1) Sube todos los tickets pendientes de SQLite hacia Firestore y Backend REST (sin duplicados).
   * 2) Descarga datos frescos desde el Backend REST AWS y Cloud Firestore hacia SQLite.
   */
  async runFullHybridSync(userUid?: string): Promise<HybridSyncSummary> {
    let pushedFirestore = 0;
    let pushedBackend = 0;
    let pulledRemote = 0;
    let failedCount = 0;

    try {
      // Fase 1: Subir pendientes de SQLite
      const pending = await getPendingSyncTickets();
      for (const ticket of pending) {
        const res = await syncSingleTicketHybrid(ticket, userUid);
        if (res.firestoreOk) pushedFirestore++;
        else failedCount++;
        if (res.backendOk) pushedBackend++;
      }

      // Fase 2: Traer tickets desde Backend REST AWS + Cloud Firestore y fusionar en SQLite
      const [backendTickets, firestoreTickets] = await Promise.all([
        ticketsApi.getTickets().catch(() => [] as Ticket[]),
        firestoreService.fetchSyncedTicketsFromFirestore().catch(() => [] as Ticket[]),
      ]);

      // Combinar sin duplicados (dando prioridad a adjuntos Base64 de Firestore si coinciden)
      const combinedMap = new Map<string, Ticket>();

      for (const bt of backendTickets) {
        const key = String(bt.id);
        combinedMap.set(key, {
          ...bt,
          localUuid: `tk-backend-${bt.id}`,
          syncedBackend: true,
        });
      }

      for (const ft of firestoreTickets) {
        const existing = combinedMap.get(String(ft.id));
        if (existing) {
          combinedMap.set(String(ft.id), {
            ...existing,
            localUuid: ft.localUuid || existing.localUuid,
            firestoreDocId: ft.firestoreDocId,
            syncedFirestore: true,
            adjuntos:
              ft.adjuntos && ft.adjuntos.length > 0
                ? [...ft.adjuntos, ...existing.adjuntos.filter((a) => !a.url.startsWith('data:image'))]
                : existing.adjuntos,
          });
        } else {
          combinedMap.set(ft.localUuid || ft.id, ft);
        }
      }

      const mergedList = Array.from(combinedMap.values());
      if (mergedList.length > 0) {
        await mergeRemoteTicketsIntoSqlite(mergedList);
        pulledRemote = mergedList.length;
      }

      const summaryMsg = `Sync completada: ${pushedFirestore} subidos a Firestore, ${pulledRemote} actualizados en SQLite.`;
      await addSyncLog('FULL_SYNC', summaryMsg, failedCount === 0 ? 'OK' : 'ERROR');

      return {
        success: failedCount === 0,
        pushedFirestore,
        pushedBackend,
        pulledRemote,
        failedCount,
        message: summaryMsg,
      };
    } catch (err: any) {
      const msg = `Error en sincronización: ${err?.message || 'Error de red'}`;
      await addSyncLog('FULL_SYNC', msg, 'ERROR');
      return {
        success: false,
        pushedFirestore,
        pushedBackend,
        pulledRemote,
        failedCount: failedCount + 1,
        message: msg,
      };
    }
  },
};
