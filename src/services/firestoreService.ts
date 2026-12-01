import {
  collection,
  doc,
  setDoc,
  getDoc,
  getDocs,
  deleteDoc,
  query,
  where,
} from 'firebase/firestore';
import { firestore, isFirebaseConfigured } from '../config/firebase';
import { Ticket, TicketAttachment } from '../types/ticket';
import { User } from '../types/auth';

const USERS_COLLECTION = 'usuarios';
const TICKETS_COLLECTION = 'tickets_sync';
const IMAGES_COLLECTION = 'evidencias_imagenes';

export interface FirestoreImageDoc {
  id: string;
  ticketUuid: string;
  ticketCodigo: string;
  nombreArchivo: string;
  mimeType: string;
  tamanoBytes: number;
  base64DataUri: string;
  uploadedByUid: string;
  createdAt: string;
}

export const firestoreService = {
  /**
   * Guarda o actualiza el perfil del usuario autenticado en Firestore (colección `usuarios`)
   */
  async saveUserProfile(uid: string, user: User): Promise<void> {
    if (!isFirebaseConfigured()) return;
    const userRef = doc(firestore, USERS_COLLECTION, uid);
    await setDoc(
      userRef,
      {
        uid,
        email: user.email,
        nombre: user.nombre,
        apellido: user.apellido ?? '',
        telefono: user.telefono ?? '',
        departamentoId: user.departamentoId ?? null,
        departamentoCodigo: user.departamentoCodigo ?? '',
        departamentoNombre: user.departamentoNombre ?? '',
        rolCodigo: user.rolCodigo ?? 'AGENTE_SOPORTE',
        rolNombre: user.rolNombre ?? 'Especialista de Operaciones',
        permisos: user.permisos || ['TICKET_CREATE', 'TICKET_UPDATE'],
        ultimoLogin: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
  },

  /**
   * Actualiza únicamente el timestamp de último acceso sin pisar teléfono ni departamento
   */
  async updateUserLastLogin(uid: string): Promise<void> {
    if (!isFirebaseConfigured()) return;
    try {
      const userRef = doc(firestore, USERS_COLLECTION, uid);
      await setDoc(
        userRef,
        {
          ultimoLogin: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
    } catch (err) {
      console.warn('[Firestore] No se pudo actualizar ultimoLogin:', err);
    }
  },

  /**
   * Obtiene el perfil enriquecido de un usuario desde Firestore (`usuarios/{uid}`)
   */
  async getUserProfile(uid: string): Promise<Partial<User> | null> {
    if (!isFirebaseConfigured()) return null;
    try {
      const snap = await getDoc(doc(firestore, USERS_COLLECTION, uid));
      if (!snap.exists()) return null;
      return snap.data() as Partial<User>;
    } catch (err) {
      console.warn('[Firestore] No se pudo leer perfil de usuario:', err);
      return null;
    }
  },

  /**
   * Guarda una imagen redimensionada/comprimida en Base64 en Firestore (`evidencias_imagenes`)
   * Alternativa 100% gratuita en plan Spark sin requerir Firebase Storage de pago.
   */
  async saveBase64Image(params: {
    ticketUuid: string;
    ticketCodigo: string;
    attachment: TicketAttachment;
    uploadedByUid: string;
  }): Promise<string> {
    const imageId =
      params.attachment.firestoreImageId || `img_${params.ticketUuid}_${params.attachment.id}`;

    if (!isFirebaseConfigured()) {
      return imageId;
    }

    const base64DataUri = params.attachment.base64DataUri || params.attachment.url;
    if (!base64DataUri || !base64DataUri.startsWith('data:image')) {
      return imageId;
    }

    const imgRef = doc(firestore, IMAGES_COLLECTION, imageId);
    const docData: FirestoreImageDoc = {
      id: imageId,
      ticketUuid: params.ticketUuid,
      ticketCodigo: params.ticketCodigo,
      nombreArchivo: params.attachment.nombreArchivo || 'evidencia.jpg',
      mimeType: params.attachment.mimeType || 'image/jpeg',
      tamanoBytes: params.attachment.tamanoBytes || 0,
      base64DataUri,
      uploadedByUid: params.uploadedByUid || 'mobile-user',
      createdAt: params.attachment.createdAt || new Date().toISOString(),
    };

    await setDoc(imgRef, docData, { merge: true });
    return imageId;
  },

  /**
   * Recupera todas las imágenes Base64 asociadas a un ticket desde Firestore
   */
  async getImagesByTicketUuid(ticketUuid: string): Promise<TicketAttachment[]> {
    if (!isFirebaseConfigured()) return [];
    try {
      const q = query(
        collection(firestore, IMAGES_COLLECTION),
        where('ticketUuid', '==', ticketUuid)
      );
      const snap = await getDocs(q);
      return snap.docs.map((d) => {
        const data = d.data() as FirestoreImageDoc;
        return {
          id: data.id,
          firestoreImageId: data.id,
          nombreArchivo: data.nombreArchivo,
          url: data.base64DataUri,
          base64DataUri: data.base64DataUri,
          tamanoBytes: data.tamanoBytes,
          mimeType: data.mimeType,
          createdAt: data.createdAt,
        };
      });
    } catch (err) {
      console.warn('[Firestore] No se pudieron recuperar imágenes Base64:', err);
      return [];
    }
  },

  /**
   * Guarda o actualiza los datos clave de un ticket en Firestore (`tickets_sync/{localUuid}`)
   * El uso de `localUuid` como ID de documento garantiza cero duplicados en sincronizaciones.
   */
  async syncTicketKeyData(ticket: Ticket, userUid?: string): Promise<string> {
    const docId = ticket.localUuid || `tk-backend-${ticket.id}`;

    if (!isFirebaseConfigured()) {
      return docId;
    }

    // 1. Subir imágenes Base64 comprimidas a la colección `evidencias_imagenes`
    const imageRefs: {
      firestoreImageId: string;
      nombreArchivo: string;
      tamanoBytes: number;
      mimeType: string;
    }[] = [];

    for (const att of ticket.adjuntos || []) {
      const dataUri = att.base64DataUri || (att.url?.startsWith('data:image') ? att.url : undefined);
      if (dataUri) {
        const imgId = await this.saveBase64Image({
          ticketUuid: docId,
          ticketCodigo: ticket.codigo,
          attachment: { ...att, base64DataUri: dataUri },
          uploadedByUid: userUid || ticket.userUid || 'mobile-user',
        });
        imageRefs.push({
          firestoreImageId: imgId,
          nombreArchivo: att.nombreArchivo,
          tamanoBytes: att.tamanoBytes,
          mimeType: att.mimeType,
        });
      }
    }

    // 2. Guardar documento clave del ticket en `tickets_sync` (sin el string pesado Base64 embebido para mantener consultas rápidas)
    const ticketRef = doc(firestore, TICKETS_COLLECTION, docId);
    await setDoc(
      ticketRef,
      {
        localUuid: docId,
        backendId: ticket.id || null,
        numericId: ticket.numericId ?? null,
        codigo: ticket.codigo,
        titulo: ticket.titulo,
        descripcion: ticket.descripcion,
        clienteId: ticket.clienteId ?? 1,
        clienteNombre: ticket.clienteNombre,
        clientePlan: ticket.clientePlan,
        telefono: ticket.telefono || '',
        categoria: ticket.categoria,
        prioridad: ticket.prioridad,
        estado: ticket.estado,
        version: ticket.version ?? 1,
        reportadoPor: ticket.reportadoPor || 'Móvil',
        asignadoA: ticket.asignadoA || null,
        userUid: userUid || ticket.userUid || null,
        comentariosCount: (ticket.comentarios || []).length,
        ultimoComentario:
          ticket.comentarios && ticket.comentarios.length > 0
            ? ticket.comentarios[ticket.comentarios.length - 1].contenido
            : null,
        evidenciasRefs: imageRefs,
        hasBase64Evidence: imageRefs.length > 0,
        createdAt: ticket.createdAt,
        updatedAt: new Date().toISOString(),
        syncedAt: new Date().toISOString(),
      },
      { merge: true }
    );

    return docId;
  },

  /**
   * Descarga tickets clave desde Firestore (incluyendo sus imágenes Base64 si existen)
   */
  async fetchSyncedTicketsFromFirestore(): Promise<Ticket[]> {
    if (!isFirebaseConfigured()) return [];

    try {
      const snap = await getDocs(collection(firestore, TICKETS_COLLECTION));
      const results: Ticket[] = [];

      for (const d of snap.docs) {
        const data = d.data();
        let adjuntos: TicketAttachment[] = [];

        if (data.hasBase64Evidence) {
          adjuntos = await this.getImagesByTicketUuid(d.id);
        }

        results.push({
          id: String(data.backendId || d.id),
          numericId: data.numericId ?? undefined,
          localUuid: d.id,
          firestoreDocId: d.id,
          codigo: data.codigo || `#FS-${d.id.slice(-4)}`,
          titulo: data.titulo || 'Ticket sincronizado',
          descripcion: data.descripcion || '',
          clienteId: data.clienteId || 1,
          clienteNombre: data.clienteNombre || 'Cliente SaaS',
          clientePlan: data.clientePlan || 'Plan Estándar',
          telefono: data.telefono || '',
          categoria: data.categoria || 'OTRO',
          prioridad: data.prioridad || 'P3',
          estado: data.estado || 'NUEVO',
          version: data.version ?? 1,
          reportadoPor: data.reportadoPor || 'Firestore Sync',
          asignadoA: data.asignadoA || undefined,
          createdAt: data.createdAt || 'Sincronizado',
          updatedAt: data.updatedAt || 'Sincronizado',
          adjuntos,
          comentarios: data.ultimoComentario
            ? [
                {
                  id: `fs-c-${d.id}`,
                  autorNombre: data.reportadoPor || 'Operaciones',
                  autorDepartamento: 'Cloud Firestore',
                  contenido: data.ultimoComentario,
                  createdAt: data.updatedAt || 'Reciente',
                },
              ]
            : [],
          syncedFirestore: true,
          syncedBackend: Boolean(data.backendId && !String(data.backendId).startsWith('local-')),
          pendingAction: 'NONE',
          userUid: data.userUid || undefined,
        });
      }

      return results;
    } catch (err) {
      console.warn('[Firestore] Error al leer tickets_sync:', err);
      return [];
    }
  },

  /**
   * Elimina el documento del ticket y sus imágenes Base64 asociadas en Firestore
   */
  async deleteTicketFromFirestore(localUuid: string): Promise<void> {
    if (!isFirebaseConfigured()) return;
    try {
      await deleteDoc(doc(firestore, TICKETS_COLLECTION, localUuid));

      const q = query(
        collection(firestore, IMAGES_COLLECTION),
        where('ticketUuid', '==', localUuid)
      );
      const snap = await getDocs(q);
      for (const imgDoc of snap.docs) {
        await deleteDoc(imgDoc.ref);
      }
    } catch (err) {
      console.warn('[Firestore] Error al eliminar ticket remoto:', err);
    }
  },
};
