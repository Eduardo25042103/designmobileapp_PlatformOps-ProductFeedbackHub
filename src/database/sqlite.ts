import * as SQLite from 'expo-sqlite';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { Ticket } from '../types/ticket';
import { ClientSaas } from '../types/client';

const DB_NAME = 'opshub_local.db';
const WEB_TICKETS_KEY = '@opshub_web_tickets_sqlite_fallback';
const WEB_CLIENTS_KEY = '@opshub_web_clients_sqlite_fallback';

let dbInstance: SQLite.SQLiteDatabase | null = null;

export interface LocalSyncStats {
  totalLocal: number;
  syncedFirestore: number;
  syncedBackend: number;
  pendingSync: number;
  totalImagesBase64: number;
}

const isWeb = Platform.OS === 'web';

export async function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (!dbInstance) {
    dbInstance = await SQLite.openDatabaseAsync(DB_NAME);
  }
  return dbInstance;
}

/**
 * Inicializa las tablas SQLite para persistencia local Offline-First
 */
export async function initDatabase(): Promise<void> {
  if (isWeb) return;

  const db = await getDatabase();
  await db.execAsync(`
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS tickets_local (
      local_uuid TEXT PRIMARY KEY NOT NULL,
      remote_id TEXT,
      numeric_id INTEGER,
      codigo TEXT NOT NULL,
      titulo TEXT NOT NULL,
      descripcion TEXT NOT NULL,
      logs_error TEXT,
      cliente_id INTEGER,
      cliente_nombre TEXT NOT NULL,
      cliente_ruc TEXT,
      cliente_plan TEXT NOT NULL,
      telefono TEXT,
      categoria TEXT NOT NULL,
      categoria_nombre TEXT,
      prioridad TEXT NOT NULL,
      prioridad_nombre TEXT,
      estado TEXT NOT NULL,
      estado_nombre TEXT,
      version INTEGER NOT NULL DEFAULT 1,
      reportado_por TEXT NOT NULL,
      asignado_a TEXT,
      canal_origen TEXT,
      adjuntos_json TEXT NOT NULL DEFAULT '[]',
      comentarios_json TEXT NOT NULL DEFAULT '[]',
      escalaciones_json TEXT NOT NULL DEFAULT '[]',
      synced_firestore INTEGER NOT NULL DEFAULT 0,
      synced_backend INTEGER NOT NULL DEFAULT 0,
      pending_action TEXT NOT NULL DEFAULT 'NONE',
      firestore_doc_id TEXT,
      user_uid TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_tickets_remote_id ON tickets_local (remote_id);
    CREATE INDEX IF NOT EXISTS idx_tickets_synced_fs ON tickets_local (synced_firestore);
    CREATE INDEX IF NOT EXISTS idx_tickets_pending ON tickets_local (pending_action);

    CREATE TABLE IF NOT EXISTS clients_cache (
      id INTEGER PRIMARY KEY NOT NULL,
      payload_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sync_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      action TEXT NOT NULL,
      detail TEXT,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
}

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapRowToTicket(row: any): Ticket {
  return {
    id: row.remote_id || row.local_uuid,
    numericId: row.numeric_id ?? undefined,
    localUuid: row.local_uuid,
    codigo: row.codigo,
    titulo: row.titulo,
    descripcion: row.descripcion,
    logsError: row.logs_error || undefined,
    clienteId: row.cliente_id ?? 1,
    clienteNombre: row.cliente_nombre,
    clienteRuc: row.cliente_ruc || '',
    clientePlan: row.cliente_plan,
    telefono: row.telefono || '',
    categoria: row.categoria,
    categoriaNombre: row.categoria_nombre || row.categoria,
    prioridad: row.prioridad,
    prioridadNombre: row.prioridad_nombre || row.prioridad,
    estado: row.estado,
    estadoNombre: row.estado_nombre || row.estado,
    version: Number(row.version) || 1,
    reportadoPor: row.reportado_por || 'Sistema',
    asignadoA: row.asignado_a || undefined,
    canalOrigen: row.canal_origen || 'MOBILE_APP',
    adjuntos: safeParseJson(row.adjuntos_json, []),
    comentarios: safeParseJson(row.comentarios_json, []),
    escalaciones: safeParseJson(row.escalaciones_json, []),
    syncedFirestore: row.synced_firestore === 1,
    syncedBackend: row.synced_backend === 1,
    pendingAction: (row.pending_action || 'NONE') as Ticket['pendingAction'],
    firestoreDocId: row.firestore_doc_id || undefined,
    userUid: row.user_uid || undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Obtiene todos los tickets almacenados localmente en SQLite (excluyendo los marcados para borrado)
 */
export async function getLocalTickets(): Promise<Ticket[]> {
  if (isWeb) {
    const raw = await AsyncStorage.getItem(WEB_TICKETS_KEY);
    const list: Ticket[] = safeParseJson(raw, []);
    return list.filter((t) => t.pendingAction !== 'DELETE');
  }

  const db = await getDatabase();
  const rows = await db.getAllAsync<any>(
    `SELECT * FROM tickets_local WHERE pending_action != 'DELETE' ORDER BY rowid DESC`
  );
  return rows.map(mapRowToTicket);
}

/**
 * Inserta o actualiza un ticket en SQLite usando su localUuid como clave única (evita duplicados)
 */
export async function upsertLocalTicket(ticket: Ticket): Promise<Ticket> {
  const localUuid = ticket.localUuid || `tk-uuid-${ticket.id}`;
  const normalized: Ticket = {
    ...ticket,
    localUuid,
    syncedFirestore: ticket.syncedFirestore ?? false,
    syncedBackend: ticket.syncedBackend ?? false,
    pendingAction: ticket.pendingAction ?? 'NONE',
  };

  if (isWeb) {
    const raw = await AsyncStorage.getItem(WEB_TICKETS_KEY);
    const list: Ticket[] = safeParseJson(raw, []);
    const idx = list.findIndex(
      (t) => t.localUuid === localUuid || (ticket.id && t.id === ticket.id)
    );
    if (idx >= 0) {
      list[idx] = normalized;
    } else {
      list.unshift(normalized);
    }
    await AsyncStorage.setItem(WEB_TICKETS_KEY, JSON.stringify(list));
    return normalized;
  }

  const db = await getDatabase();
  await db.runAsync(
    `INSERT INTO tickets_local (
      local_uuid, remote_id, numeric_id, codigo, titulo, descripcion, logs_error,
      cliente_id, cliente_nombre, cliente_ruc, cliente_plan, telefono,
      categoria, categoria_nombre, prioridad, prioridad_nombre, estado, estado_nombre,
      version, reportado_por, asignado_a, canal_origen,
      adjuntos_json, comentarios_json, escalaciones_json,
      synced_firestore, synced_backend, pending_action, firestore_doc_id, user_uid,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(local_uuid) DO UPDATE SET
      remote_id = COALESCE(excluded.remote_id, tickets_local.remote_id),
      numeric_id = COALESCE(excluded.numeric_id, tickets_local.numeric_id),
      codigo = excluded.codigo,
      titulo = excluded.titulo,
      descripcion = excluded.descripcion,
      logs_error = COALESCE(excluded.logs_error, tickets_local.logs_error),
      cliente_id = excluded.cliente_id,
      cliente_nombre = excluded.cliente_nombre,
      cliente_ruc = excluded.cliente_ruc,
      cliente_plan = excluded.cliente_plan,
      telefono = excluded.telefono,
      categoria = excluded.categoria,
      categoria_nombre = excluded.categoria_nombre,
      prioridad = excluded.prioridad,
      prioridad_nombre = excluded.prioridad_nombre,
      estado = excluded.estado,
      estado_nombre = excluded.estado_nombre,
      version = excluded.version,
      reportado_por = excluded.reportado_por,
      asignado_a = excluded.asignado_a,
      canal_origen = excluded.canal_origen,
      adjuntos_json = excluded.adjuntos_json,
      comentarios_json = excluded.comentarios_json,
      escalaciones_json = excluded.escalaciones_json,
      synced_firestore = excluded.synced_firestore,
      synced_backend = excluded.synced_backend,
      pending_action = excluded.pending_action,
      firestore_doc_id = COALESCE(excluded.firestore_doc_id, tickets_local.firestore_doc_id),
      user_uid = COALESCE(excluded.user_uid, tickets_local.user_uid),
      updated_at = excluded.updated_at`,
    [
      localUuid,
      normalized.id || null,
      normalized.numericId ?? null,
      normalized.codigo,
      normalized.titulo,
      normalized.descripcion,
      normalized.logsError || null,
      normalized.clienteId ?? 1,
      normalized.clienteNombre,
      normalized.clienteRuc || '',
      normalized.clientePlan,
      normalized.telefono || '',
      normalized.categoria,
      normalized.categoriaNombre || normalized.categoria,
      normalized.prioridad,
      normalized.prioridadNombre || normalized.prioridad,
      normalized.estado,
      normalized.estadoNombre || normalized.estado,
      normalized.version ?? 1,
      normalized.reportadoPor || 'Sistema',
      normalized.asignadoA || null,
      normalized.canalOrigen || 'MOBILE_APP',
      JSON.stringify(normalized.adjuntos || []),
      JSON.stringify(normalized.comentarios || []),
      JSON.stringify(normalized.escalaciones || []),
      normalized.syncedFirestore ? 1 : 0,
      normalized.syncedBackend ? 1 : 0,
      normalized.pendingAction || 'NONE',
      normalized.firestoreDocId || null,
      normalized.userUid || null,
      normalized.createdAt || new Date().toLocaleString('es-PE'),
      normalized.updatedAt || new Date().toLocaleString('es-PE'),
    ]
  );

  return normalized;
}

/**
 * Fusiona tickets remotos (Backend REST / Firestore) en SQLite sin sobrescribir cambios offline pendientes
 */
export async function mergeRemoteTicketsIntoSqlite(remoteTickets: Ticket[]): Promise<Ticket[]> {
  const existingLocal = await getLocalTickets();
  const byRemoteId = new Map<string, Ticket>();
  const byUuid = new Map<string, Ticket>();

  for (const t of existingLocal) {
    if (t.id) byRemoteId.set(String(t.id), t);
    if (t.localUuid) byUuid.set(t.localUuid, t);
  }

  for (const remote of remoteTickets) {
    const match =
      (remote.localUuid ? byUuid.get(remote.localUuid) : undefined) ||
      byRemoteId.get(String(remote.id));

    // No pisar si el registro local tiene cambios pendientes sin sincronizar
    if (match && match.pendingAction && match.pendingAction !== 'NONE') {
      continue;
    }

    // Preservar adjuntos Base64 locales/Firestore si el backend no los devuelve
    const mergedAdjuntos =
      remote.adjuntos && remote.adjuntos.length > 0
        ? remote.adjuntos
        : match?.adjuntos || [];

    const toSave: Ticket = {
      ...remote,
      localUuid: match?.localUuid || remote.localUuid || `tk-backend-${remote.id}`,
      adjuntos: mergedAdjuntos,
      syncedBackend: remote.syncedBackend ?? true,
      syncedFirestore: match?.syncedFirestore || remote.syncedFirestore || false,
      firestoreDocId: match?.firestoreDocId || remote.firestoreDocId,
      pendingAction: 'NONE',
    };

    await upsertLocalTicket(toSave);
  }

  return await getLocalTickets();
}

/**
 * Obtiene tickets que aún tienen cambios pendientes de subir a Firestore o Backend
 */
export async function getPendingSyncTickets(): Promise<Ticket[]> {
  if (isWeb) {
    const raw = await AsyncStorage.getItem(WEB_TICKETS_KEY);
    const list: Ticket[] = safeParseJson(raw, []);
    return list.filter(
      (t) =>
        (t.pendingAction && t.pendingAction !== 'NONE') ||
        !t.syncedFirestore
    );
  }

  const db = await getDatabase();
  const rows = await db.getAllAsync<any>(
    `SELECT * FROM tickets_local WHERE pending_action != 'NONE' OR synced_firestore = 0`
  );
  return rows.map(mapRowToTicket);
}

/**
 * Marca un ticket como sincronizado tras enviarse a Firestore y/o Backend
 */
export async function markTicketSynced(
  localUuid: string,
  opts: {
    syncedFirestore?: boolean;
    syncedBackend?: boolean;
    remoteId?: string;
    numericId?: number;
    codigo?: string;
    firestoreDocId?: string;
    pendingAction?: 'NONE' | 'CREATE' | 'UPDATE' | 'DELETE';
  }
): Promise<void> {
  if (isWeb) {
    const raw = await AsyncStorage.getItem(WEB_TICKETS_KEY);
    const list: Ticket[] = safeParseJson(raw, []);
    const updated = list.map((t) => {
      if (t.localUuid !== localUuid) return t;
      return {
        ...t,
        id: opts.remoteId ?? t.id,
        numericId: opts.numericId ?? t.numericId,
        codigo: opts.codigo ?? t.codigo,
        syncedFirestore: opts.syncedFirestore ?? t.syncedFirestore,
        syncedBackend: opts.syncedBackend ?? t.syncedBackend,
        firestoreDocId: opts.firestoreDocId ?? t.firestoreDocId,
        pendingAction: opts.pendingAction ?? t.pendingAction,
      };
    });
    await AsyncStorage.setItem(WEB_TICKETS_KEY, JSON.stringify(updated));
    return;
  }

  const db = await getDatabase();
  const existingRow = await db.getFirstAsync<any>(
    'SELECT * FROM tickets_local WHERE local_uuid = ?',
    [localUuid]
  );
  if (!existingRow) return;

  await db.runAsync(
    `UPDATE tickets_local SET
      remote_id = ?,
      numeric_id = ?,
      codigo = ?,
      synced_firestore = ?,
      synced_backend = ?,
      firestore_doc_id = ?,
      pending_action = ?,
      updated_at = ?
    WHERE local_uuid = ?`,
    [
      opts.remoteId ?? existingRow.remote_id,
      opts.numericId ?? existingRow.numeric_id,
      opts.codigo ?? existingRow.codigo,
      opts.syncedFirestore !== undefined
        ? opts.syncedFirestore
          ? 1
          : 0
        : existingRow.synced_firestore,
      opts.syncedBackend !== undefined
        ? opts.syncedBackend
          ? 1
          : 0
        : existingRow.synced_backend,
      opts.firestoreDocId ?? existingRow.firestore_doc_id,
      opts.pendingAction ?? existingRow.pending_action,
      new Date().toLocaleString('es-PE'),
      localUuid,
    ]
  );
}

/**
 * Elimina un ticket de SQLite (por id o localUuid)
 */
export async function deleteLocalTicket(idOrUuid: string): Promise<void> {
  if (isWeb) {
    const raw = await AsyncStorage.getItem(WEB_TICKETS_KEY);
    const list: Ticket[] = safeParseJson(raw, []);
    const filtered = list.filter((t) => t.id !== idOrUuid && t.localUuid !== idOrUuid);
    await AsyncStorage.setItem(WEB_TICKETS_KEY, JSON.stringify(filtered));
    return;
  }

  const db = await getDatabase();
  await db.runAsync(
    'DELETE FROM tickets_local WHERE local_uuid = ? OR remote_id = ?',
    [idOrUuid, idOrUuid]
  );
}

/**
 * Cachea clientes SaaS desde el Backend REST en SQLite para uso offline
 */
export async function cacheClientsSqlite(clients: ClientSaas[]): Promise<void> {
  if (isWeb) {
    await AsyncStorage.setItem(WEB_CLIENTS_KEY, JSON.stringify(clients));
    return;
  }

  const db = await getDatabase();
  const now = new Date().toISOString();
  await db.withTransactionAsync(async () => {
    for (const c of clients) {
      await db.runAsync(
        `INSERT OR REPLACE INTO clients_cache (id, payload_json, updated_at) VALUES (?, ?, ?)`,
        [c.id, JSON.stringify(c), now]
      );
    }
  });
}

/**
 * Recupera clientes SaaS cacheados desde SQLite
 */
export async function getCachedClientsSqlite(): Promise<ClientSaas[]> {
  if (isWeb) {
    const raw = await AsyncStorage.getItem(WEB_CLIENTS_KEY);
    return safeParseJson(raw, []);
  }

  const db = await getDatabase();
  const rows = await db.getAllAsync<any>('SELECT payload_json FROM clients_cache ORDER BY id ASC');
  return rows.map((r) => safeParseJson<ClientSaas>(r.payload_json, null as any)).filter(Boolean);
}

/**
 * Registra un evento de auditoría de sincronización en SQLite
 */
export async function addSyncLog(action: string, detail: string, status: 'OK' | 'ERROR'): Promise<void> {
  if (isWeb) return;
  try {
    const db = await getDatabase();
    await db.runAsync(
      'INSERT INTO sync_logs (action, detail, status, created_at) VALUES (?, ?, ?, ?)',
      [action, detail, status, new Date().toISOString()]
    );
  } catch {
    // Silencioso
  }
}

/**
 * Calcula estadísticas reales de persistencia SQLite y sincronización en la nube
 */
export async function getLocalSyncStats(): Promise<LocalSyncStats> {
  const tickets = await getLocalTickets();
  let syncedFirestore = 0;
  let syncedBackend = 0;
  let pendingSync = 0;
  let totalImagesBase64 = 0;

  for (const t of tickets) {
    if (t.syncedFirestore) syncedFirestore++;
    if (t.syncedBackend) syncedBackend++;
    if (!t.syncedFirestore || (t.pendingAction && t.pendingAction !== 'NONE')) {
      pendingSync++;
    }
    for (const att of t.adjuntos || []) {
      if (att.base64DataUri || att.url?.startsWith('data:image')) {
        totalImagesBase64++;
      }
    }
  }

  return {
    totalLocal: tickets.length,
    syncedFirestore,
    syncedBackend,
    pendingSync,
    totalImagesBase64,
  };
}
