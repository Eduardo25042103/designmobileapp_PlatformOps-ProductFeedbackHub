import React, {
  createContext,
  useContext,
  useReducer,
  useEffect,
  useRef,
  useCallback,
  ReactNode,
} from 'react';
import {
  Ticket,
  CreateTicketInput,
  UpdateTicketInput,
} from '../types/ticket';
import { ticketsApi } from '../api/ticketsApi';
import {
  initDatabase,
  getLocalTickets,
  upsertLocalTicket,
  deleteLocalTicket,
  getLocalSyncStats,
  LocalSyncStats,
} from '../database/sqlite';
import {
  syncService,
  syncSingleTicketHybrid,
  HybridSyncSummary,
} from '../services/syncService';
import { firestoreService } from '../services/firestoreService';
import { useAuth } from './AuthContext';
import { useNetwork } from './NetworkContext';

// ============================================================================
// 1. Tipos de Estado y Acciones (SQLite Offline-First + Firestore + AWS REST)
// ============================================================================
interface TicketState {
  tickets: Ticket[];
  loading: boolean;
  refreshing: boolean;
  syncing: boolean;
  error: string | null;
  lastUpdated: string;
  syncStats: LocalSyncStats;
}

type TicketAction =
  | { type: 'LOAD_START' }
  | { type: 'SYNC_START' }
  | { type: 'SYNC_END' }
  | { type: 'LOAD_SUCCESS'; payload: { tickets: Ticket[]; stats: LocalSyncStats } }
  | { type: 'SILENT_SYNC'; payload: { tickets: Ticket[]; stats: LocalSyncStats } }
  | { type: 'LOAD_ERROR'; payload: string }
  | { type: 'ADD_TICKET'; payload: { ticket: Ticket; stats: LocalSyncStats } }
  | { type: 'UPDATE_TICKET'; payload: { ticket: Ticket; stats: LocalSyncStats } }
  | { type: 'DELETE_TICKET'; payload: { id: string; stats: LocalSyncStats } };

const defaultStats: LocalSyncStats = {
  totalLocal: 0,
  syncedFirestore: 0,
  syncedBackend: 0,
  pendingSync: 0,
  totalImagesBase64: 0,
};

const initialState: TicketState = {
  tickets: [],
  loading: true,
  refreshing: false,
  syncing: false,
  error: null,
  lastUpdated: new Date().toLocaleTimeString(),
  syncStats: defaultStats,
};

function ticketReducer(state: TicketState, action: TicketAction): TicketState {
  switch (action.type) {
    case 'LOAD_START':
      return { ...state, loading: state.tickets.length === 0, refreshing: true, error: null };

    case 'SYNC_START':
      return { ...state, syncing: true };

    case 'SYNC_END':
      return { ...state, syncing: false };

    case 'LOAD_SUCCESS':
      return {
        ...state,
        loading: false,
        refreshing: false,
        syncing: false,
        tickets: action.payload.tickets,
        syncStats: action.payload.stats,
        lastUpdated: new Date().toLocaleTimeString(),
      };

    case 'SILENT_SYNC':
      return {
        ...state,
        tickets: action.payload.tickets,
        syncStats: action.payload.stats,
        lastUpdated: new Date().toLocaleTimeString(),
      };

    case 'LOAD_ERROR':
      return { ...state, loading: false, refreshing: false, syncing: false, error: action.payload };

    case 'ADD_TICKET':
      return {
        ...state,
        tickets: [
          action.payload.ticket,
          ...state.tickets.filter((t) => t.localUuid !== action.payload.ticket.localUuid),
        ],
        syncStats: action.payload.stats,
        lastUpdated: new Date().toLocaleTimeString(),
      };

    case 'UPDATE_TICKET':
      return {
        ...state,
        tickets: state.tickets.map((t) =>
          t.id === action.payload.ticket.id ||
          (t.localUuid && t.localUuid === action.payload.ticket.localUuid)
            ? action.payload.ticket
            : t
        ),
        syncStats: action.payload.stats,
        lastUpdated: new Date().toLocaleTimeString(),
      };

    case 'DELETE_TICKET':
      return {
        ...state,
        tickets: state.tickets.filter(
          (t) => t.id !== action.payload.id && t.localUuid !== action.payload.id
        ),
        syncStats: action.payload.stats,
        lastUpdated: new Date().toLocaleTimeString(),
      };

    default:
      return state;
  }
}

function generateLocalUuid(): string {
  return `tk-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 8)}`;
}

// ============================================================================
// 2. Contrato del Context API
// ============================================================================
interface TicketContextType {
  tickets: Ticket[];
  loading: boolean;
  refreshing: boolean;
  syncing: boolean;
  error: string | null;
  lastUpdated: string;
  syncStats: LocalSyncStats;
  refreshTickets: () => Promise<void>;
  syncNow: () => Promise<HybridSyncSummary>;
  syncSingleTicket: (idOrUuid: string) => Promise<boolean>;
  getTicketById: (id: string) => Ticket | undefined;
  createTicket: (input: CreateTicketInput) => Promise<Ticket>;
  updateTicket: (id: string, input: UpdateTicketInput) => Promise<Ticket>;
  deleteTicket: (id: string) => Promise<boolean>;
  simulateExternalConflict: (id: string) => Promise<number>;
}

const TicketContext = createContext<TicketContextType | undefined>(undefined);

// ============================================================================
// 3. Provider Híbrido: SQLite Local + Cloud Firestore + AWS REST Backend
// ============================================================================
export const TicketProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [state, dispatch] = useReducer(ticketReducer, initialState);
  const { user } = useAuth();
  const { isOffline, isConnected } = useNetwork();
  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const prevOfflineRef = useRef<boolean>(isOffline);

  const userUid = user?.firebaseUid || (user?.id ? String(user.id) : undefined);

  // Cargar desde SQLite local inmediatamente y luego sincronizar con nube si hay red
  const loadFromSqlite = useCallback(async (isSilent = false) => {
    await initDatabase();
    const localTickets = await getLocalTickets();
    const stats = await getLocalSyncStats();
    dispatch({
      type: isSilent ? 'SILENT_SYNC' : 'LOAD_SUCCESS',
      payload: { tickets: localTickets, stats },
    });
    return localTickets;
  }, []);

  const syncNow = useCallback(async (): Promise<HybridSyncSummary> => {
    dispatch({ type: 'SYNC_START' });
    try {
      await initDatabase();
      const summary = await syncService.runFullHybridSync(userUid);
      await loadFromSqlite(false);
      return summary;
    } catch (err: any) {
      dispatch({ type: 'SYNC_END' });
      return {
        success: false,
        pushedFirestore: 0,
        pushedBackend: 0,
        pulledRemote: 0,
        failedCount: 1,
        message: err?.message || 'Error al sincronizar',
      };
    }
  }, [userUid, loadFromSqlite]);

  const fetchTickets = useCallback(
    async (isManual = false) => {
      if (isManual) {
        dispatch({ type: 'LOAD_START' });
      }
      try {
        // 1. Siempre leer primero desde SQLite local (instantáneo y 100% offline-first)
        const localData = await loadFromSqlite(!isManual && state.tickets.length > 0);

        // 2. Si hay conexión a internet, sincronizar en paralelo con Backend REST + Firestore
        if (!isOffline) {
          await syncService.runFullHybridSync(userUid);
          await loadFromSqlite(!isManual && localData.length > 0);
        }
      } catch (err: any) {
        if (isManual) {
          dispatch({
            type: 'LOAD_ERROR',
            payload: err.message || 'Error al cargar datos locales o remotos',
          });
        }
      }
    },
    [isOffline, userUid, loadFromSqlite, state.tickets.length]
  );

  // Arranque inicial + Live Polling cada 30 segundos (solo cuando hay red)
  useEffect(() => {
    fetchTickets(true);

    pollingRef.current = setInterval(() => {
      if (!isOffline) {
        fetchTickets(false);
      }
    }, 30000);

    return () => {
      if (pollingRef.current) clearInterval(pollingRef.current);
    };
  }, []);

  // Auto-sincronización al recuperar conexión a internet (Offline -> Online)
  useEffect(() => {
    if (prevOfflineRef.current && !isOffline && isConnected) {
      console.log('[AutoSync] Internet restablecido. Sincronizando SQLite -> Firestore & Backend...');
      syncNow();
    }
    prevOfflineRef.current = isOffline;
  }, [isOffline, isConnected, syncNow]);

  const refreshTickets = async () => {
    await fetchTickets(true);
  };

  const getTicketById = (id: string) => {
    return state.tickets.find(
      (t) => t.id === id || t.localUuid === id || String(t.numericId) === id
    );
  };

  /**
   * Crea un ticket:
   * 1) Lo guarda inmediatamente en SQLite (incluyendo imagen Base64 redimensionada).
   * 2) Si hay red, lo sincroniza en paralelo con Cloud Firestore y Backend REST AWS.
   */
  const createTicket = async (input: CreateTicketInput): Promise<Ticket> => {
    await initDatabase();
    const localUuid = generateLocalUuid();
    const tempCode = `#TK-${Math.floor(1100 + Math.random() * 8800)}`;
    const nowStr = new Date().toLocaleString('es-PE');

    const localTicket: Ticket = {
      id: `local-${localUuid}`,
      localUuid,
      codigo: tempCode,
      titulo: input.titulo,
      descripcion: input.descripcion,
      clienteId: input.clienteId || 1,
      clienteNombre: input.clienteNombre,
      clientePlan: input.clientePlan,
      telefono: input.telefono,
      categoria: input.categoria,
      prioridad: input.prioridad,
      estado: 'NUEVO',
      estadoNombre: 'Nuevo',
      version: 1,
      reportadoPor:
        input.reportadoPor ||
        (user ? `${user.nombre} ${user.apellido || ''}`.trim() : 'Tú (Móvil)'),
      canalOrigen: 'MOBILE_APP',
      createdAt: nowStr,
      updatedAt: nowStr,
      adjuntos:
        input.adjuntoBase64 || input.adjuntoUrl
          ? [
              {
                id: Date.now(),
                nombreArchivo: input.adjuntoNombre || 'evidencia_comprimida.jpg',
                url: input.adjuntoBase64 || input.adjuntoUrl || '',
                base64DataUri: input.adjuntoBase64,
                tamanoBytes: input.adjuntoBytes || 65000,
                mimeType: 'image/jpeg',
                createdAt: nowStr,
              },
            ]
          : [],
      comentarios: [],
      syncedFirestore: false,
      syncedBackend: false,
      pendingAction: 'CREATE',
      userUid,
    };

    // Paso 1: Persistencia inmediata en SQLite local
    await upsertLocalTicket(localTicket);
    let finalTicket = localTicket;

    // Paso 2: Si hay internet, sincronizar inmediatamente con Firestore + AWS REST Backend
    if (!isOffline) {
      const res = await syncSingleTicketHybrid(localTicket, userUid);
      finalTicket = res.updatedTicket;
    }

    const stats = await getLocalSyncStats();
    dispatch({ type: 'ADD_TICKET', payload: { ticket: finalTicket, stats } });
    return finalTicket;
  };

  /**
   * Actualiza estado y comentario:
   * - Si hay red y el ticket existe en AWS REST, valida Bloqueo Optimista (HTTP 409) en backend y replica a Firestore + SQLite.
   * - Si está offline, guarda la actualización en SQLite y la deja en cola (`pendingAction: 'UPDATE'`).
   */
  const updateTicket = async (
    id: string,
    input: UpdateTicketInput
  ): Promise<Ticket> => {
    await initDatabase();
    const current = getTicketById(id);

    if (!isOffline && current?.numericId) {
      try {
        // Intentar actualizar contra Backend REST (preserva demostración de conflicto HTTP 409)
        const updatedFromBackend = await ticketsApi.updateTicket(String(current.numericId), input);
        const merged: Ticket = {
          ...updatedFromBackend,
          localUuid: current.localUuid || `tk-backend-${updatedFromBackend.id}`,
          adjuntos:
            updatedFromBackend.adjuntos.length > 0
              ? updatedFromBackend.adjuntos
              : current.adjuntos || [],
          syncedBackend: true,
          syncedFirestore: false,
          pendingAction: 'NONE',
          userUid,
        };

        await upsertLocalTicket(merged);

        // Replicar cambio también en Cloud Firestore
        try {
          const fsId = await firestoreService.syncTicketKeyData(merged, userUid);
          merged.syncedFirestore = true;
          merged.firestoreDocId = fsId;
          await upsertLocalTicket(merged);
        } catch (fsErr) {
          console.warn('[Firestore] Pendiente sync de actualización:', fsErr);
        }

        const stats = await getLocalSyncStats();
        dispatch({ type: 'UPDATE_TICKET', payload: { ticket: merged, stats } });
        return merged;
      } catch (err: any) {
        if (err.response?.status === 409 || err.message?.includes('409')) {
          throw err;
        }
        // Si el backend REST no aceptó el token o no respondió, continuar con SQLite + Firestore
      }
    }

    // Actualización local en SQLite + sincronización inmediata a Firestore si hay conexión
    if (!current) {
      throw new Error('Ticket no encontrado en base de datos local SQLite');
    }

    // Validación de concurrencia local si la versión en SQLite ya avanzó
    if (input.version !== current.version) {
      const conflictError: any = new Error(
        'Conflicto de Concurrencia (HTTP 409): El ticket fue modificado externamente.'
      );
      conflictError.response = {
        status: 409,
        data: {
          message: 'Conflicto de concurrencia: La versión actual es más reciente.',
          serverVersion: current.version,
        },
      };
      throw conflictError;
    }

    const nowStr = new Date().toLocaleString('es-PE');
    const authorLabel = user
      ? `${user.nombre} ${user.apellido || ''}`.trim()
      : 'Usuario Móvil';
    const localUpdated: Ticket = {
      ...current,
      estado: input.estado || current.estado,
      prioridad: input.prioridad || current.prioridad,
      version: (current.version || 1) + 1,
      updatedAt: nowStr,
      comentarios: input.nuevoComentario
        ? [
            ...(current.comentarios || []),
            {
              id: Date.now(),
              ticketId: current.id,
              autorNombre: isOffline ? `${authorLabel} (Offline)` : authorLabel,
              autorDepartamento: user?.departamentoNombre || 'Operaciones',
              contenido: input.nuevoComentario,
              createdAt: nowStr,
            },
          ]
        : current.comentarios || [],
      syncedFirestore: false,
      syncedBackend: current.syncedBackend ?? false,
      pendingAction: current.pendingAction === 'CREATE' ? 'CREATE' : 'UPDATE',
    };

    await upsertLocalTicket(localUpdated);

    if (!isOffline) {
      try {
        const fsId = await firestoreService.syncTicketKeyData(localUpdated, userUid);
        localUpdated.syncedFirestore = true;
        localUpdated.firestoreDocId = fsId;
        localUpdated.pendingAction = 'NONE';
        await upsertLocalTicket(localUpdated);
      } catch (fsErr) {
        console.warn('[Firestore] Pendiente sync de actualización:', fsErr);
      }
    }

    const stats = await getLocalSyncStats();
    dispatch({ type: 'UPDATE_TICKET', payload: { ticket: localUpdated, stats } });
    return localUpdated;
  };

  /**
   * Elimina el ticket en SQLite y, si hay red, también en Firestore y Backend REST
   */
  const deleteTicket = async (id: string): Promise<boolean> => {
    await initDatabase();
    const current = getTicketById(id);
    const localUuid = current?.localUuid || id;

    if (!isOffline) {
      await ticketsApi.deleteTicket(id).catch(() => {});
      await firestoreService.deleteTicketFromFirestore(localUuid).catch(() => {});
      await deleteLocalTicket(localUuid);
    } else if (current) {
      // Marcar para borrado diferido cuando regrese internet
      await upsertLocalTicket({
        ...current,
        pendingAction: 'DELETE',
        syncedFirestore: false,
        syncedBackend: false,
      });
    } else {
      await deleteLocalTicket(id);
    }

    const stats = await getLocalSyncStats();
    dispatch({ type: 'DELETE_TICKET', payload: { id: localUuid, stats } });
    return true;
  };

  const syncSingleTicket = async (idOrUuid: string): Promise<boolean> => {
    const target = getTicketById(idOrUuid);
    if (!target || isOffline) return false;
    dispatch({ type: 'SYNC_START' });
    try {
      const res = await syncSingleTicketHybrid(target, userUid);
      const stats = await getLocalSyncStats();
      dispatch({ type: 'UPDATE_TICKET', payload: { ticket: res.updatedTicket, stats } });
      dispatch({ type: 'SYNC_END' });
      return res.firestoreOk;
    } catch {
      dispatch({ type: 'SYNC_END' });
      return false;
    }
  };

  const simulateExternalConflict = async (id: string): Promise<number> => {
    const current = getTicketById(id);
    if (!current) return 2;
    const bumpedVersion = (current.version || 1) + 1;
    const updated: Ticket = {
      ...current,
      version: bumpedVersion,
      estado: 'EN_QA',
      comentarios: [
        ...(current.comentarios || []),
        {
          id: Date.now(),
          ticketId: current.id,
          autorNombre: 'Colaborador Remoto (Concurrencia)',
          autorDepartamento: 'TI & Desarrollo',
          contenido: `Versión actualizada remotamente a v${bumpedVersion}.`,
          createdAt: new Date().toLocaleString('es-PE'),
        },
      ],
    };
    await upsertLocalTicket(updated);
    const stats = await getLocalSyncStats();
    dispatch({ type: 'UPDATE_TICKET', payload: { ticket: updated, stats } });
    return bumpedVersion;
  };

  return (
    <TicketContext.Provider
      value={{
        tickets: state.tickets,
        loading: state.loading,
        refreshing: state.refreshing,
        syncing: state.syncing,
        error: state.error,
        lastUpdated: state.lastUpdated,
        syncStats: state.syncStats,
        refreshTickets,
        syncNow,
        syncSingleTicket,
        getTicketById,
        createTicket,
        updateTicket,
        deleteTicket,
        simulateExternalConflict,
      }}
    >
      {children}
    </TicketContext.Provider>
  );
};

export const useTickets = (): TicketContextType => {
  const context = useContext(TicketContext);
  if (!context) {
    throw new Error('useTickets debe usarse dentro de un TicketProvider');
  }
  return context;
};
