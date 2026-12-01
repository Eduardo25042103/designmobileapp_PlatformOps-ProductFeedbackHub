import {
  Ticket,
  UpdateTicketInput,
  CreateTicketInput,
  TicketStatus,
  TicketPriority,
  TicketCategory,
} from '../types/ticket';
import { apiClient } from './client';
import { ApiResponse } from '../types/auth';
import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';

const STATUS_MAP: Record<TicketStatus, { id: number; nombre: string }> = {
  NUEVO: { id: 1, nombre: 'Nuevo' },
  EN_DIAGNOSTICO: { id: 2, nombre: 'En Diagnóstico' },
  EN_DESARROLLO: { id: 3, nombre: 'En Desarrollo' },
  EN_QA: { id: 4, nombre: 'En QA' },
  RESUELTO: { id: 5, nombre: 'Resuelto' },
  CERRADO: { id: 6, nombre: 'Cerrado' },
};

const PRIORITY_MAP: Record<TicketPriority, { id: number; nombre: string }> = {
  P1: { id: 1, nombre: 'P1 Crítico' },
  P2: { id: 2, nombre: 'P2 Alta' },
  P3: { id: 3, nombre: 'P3 Media' },
  P4: { id: 4, nombre: 'P4 Baja' },
};

const CATEGORY_MAP: Record<TicketCategory, { id: number; nombre: string }> = {
  FIRMA_ELECTRONICA: { id: 1, nombre: 'Firma Electrónica' },
  BASE_DE_DATOS: { id: 2, nombre: 'Base de Datos' },
  AUTENTICACION: { id: 3, nombre: 'Autenticación' },
  IMPRESION: { id: 4, nombre: 'Impresión' },
  API: { id: 5, nombre: 'APIs & Webhooks' },
  OTRO: { id: 6, nombre: 'Otro' },
};

function mapDtoToTicket(dto: any): Ticket {
  const estadoCode = (dto.estadoCodigo || dto.estado || 'NUEVO').toUpperCase() as TicketStatus;
  const prioridadCode = (dto.prioridadCodigo || dto.prioridad || 'P3').toUpperCase() as TicketPriority;
  const categoriaCode = (dto.categoriaCodigo || dto.categoria || 'OTRO').toUpperCase() as TicketCategory;

  return {
    id: String(dto.id),
    numericId: Number(dto.id),
    codigo: dto.codigo ? (dto.codigo.startsWith('#') ? dto.codigo : `#${dto.codigo}`) : `#TK-${dto.id}`,
    titulo: dto.titulo || 'Sin Título',
    descripcion: dto.descripcion || '',
    logsError: dto.logsError,
    clienteId: dto.clienteId || 1,
    clienteNombre: dto.clienteRazonSocial || dto.clienteNombre || 'Cliente General',
    clienteRuc: dto.clienteRuc || '',
    clientePlan: dto.clientePlan || 'Plan Estándar',
    telefono: dto.telefonoContacto || dto.telefono || '',
    categoria: categoriaCode in CATEGORY_MAP ? categoriaCode : 'OTRO',
    categoriaNombre: dto.categoriaNombre || CATEGORY_MAP[categoriaCode]?.nombre || 'General',
    prioridad: prioridadCode in PRIORITY_MAP ? prioridadCode : 'P3',
    prioridadNombre: dto.prioridadNombre || PRIORITY_MAP[prioridadCode]?.nombre || 'P3 Media',
    estado: estadoCode in STATUS_MAP ? estadoCode : 'NUEVO',
    estadoNombre: dto.estadoNombre || STATUS_MAP[estadoCode]?.nombre || 'Nuevo',
    version: dto.version ?? 1,
    reportadoPorId: dto.reportadoPorId,
    reportadoPor: dto.reportadoPorNombre || dto.reportadoPor || 'Sistema',
    asignadoAId: dto.asignadoAId,
    asignadoA: dto.asignadoANombre || dto.asignadoA,
    canalOrigen: dto.canalOrigen || 'MOBILE',
    createdAt: dto.createdAt ? new Date(dto.createdAt).toLocaleString('es-PE') : 'Reciente',
    updatedAt: dto.updatedAt ? new Date(dto.updatedAt).toLocaleString('es-PE') : 'Reciente',
    fechaCierre: dto.fechaCierre,
    adjuntos: Array.isArray(dto.adjuntos)
      ? dto.adjuntos.map((a: any) => ({
          id: a.id,
          nombreArchivo: a.nombreArchivo || 'archivo_adjunto',
          url: a.s3Url || a.url || '',
          tamanoBytes: a.tamanioBytes || a.tamanoBytes || 0,
          mimeType: a.tipoMime || a.mimeType || 'image/jpeg',
          createdAt: a.createdAt,
        }))
      : [],
    comentarios: Array.isArray(dto.comentarios)
      ? dto.comentarios.map((c: any) => ({
          id: c.id,
          ticketId: c.ticketId || dto.id,
          autorNombre: c.usuarioNombre || c.autorNombre || 'Colaborador',
          autorDepartamento: c.autorDepartamento || 'Operaciones',
          contenido: c.comentario || c.contenido || '',
          esPrivadoTi: c.esPrivadoTi,
          createdAt: c.createdAt ? new Date(c.createdAt).toLocaleString('es-PE') : 'Hace un momento',
        }))
      : [],
    escalaciones: Array.isArray(dto.escalaciones)
      ? dto.escalaciones.map((e: any) => ({
          id: e.id,
          escaladoPorNombre: e.escaladoPorNombre || '',
          asignadoANombre: e.asignadoANombre || '',
          motivoEscalacion: e.motivoEscalacion || '',
          diagnosticoInicial: e.diagnosticoInicial,
          createdAt: e.createdAt,
        }))
      : [],
  };
}

export const ticketsApi = {
  /**
   * Consulta listado real de tickets desde AWS Lambda / RDS MySQL (sin inyectar data mock)
   */
  async getTickets(): Promise<Ticket[]> {
    const response = await apiClient.get<ApiResponse<any[]>>('/tickets');
    const rawList = response.data?.data || response.data;
    if (Array.isArray(rawList)) {
      return rawList.map(mapDtoToTicket);
    }
    return [];
  },

  /**
   * Consulta detalle real de un ticket desde el Backend REST
   */
  async getTicketById(id: string): Promise<Ticket> {
    const response = await apiClient.get<ApiResponse<any>>(`/tickets/${id}`);
    const rawData = response.data?.data || response.data;
    if (rawData && rawData.id) {
      return mapDtoToTicket(rawData);
    }
    throw new Error('Ticket no encontrado en Backend REST');
  },

  /**
   * Actualización de estado del ticket en Backend REST (Bloqueo Optimista HTTP 409)
   */
  async updateTicket(id: string, input: UpdateTicketInput): Promise<Ticket> {
    const numericId = parseInt(id, 10);
    if (Number.isNaN(numericId)) {
      throw new Error('Ticket solo local/Firestore (sin ID numérico en RDS)');
    }

    const nuevoEstado = input.estado || 'EN_DIAGNOSTICO';
    const nuevoEstadoId = STATUS_MAP[nuevoEstado]?.id || 2;

    const requestBody = {
      nuevoEstadoId,
      currentVersion: input.version,
      comentario: input.nuevoComentario || undefined,
    };

    const response = await apiClient.put<ApiResponse<any>>(
      `/tickets/${numericId}/status`,
      requestBody
    );
    const raw = response.data?.data || response.data;
    return mapDtoToTicket(raw);
  },

  /**
   * Genera URL prefirmada de Amazon S3 con vigencia de 5 minutos
   */
  async getPresignedUploadUrl(
    fileName: string,
    mimeType: string,
    ticketId: number = 1
  ): Promise<{ uploadUrl: string; fileKey: string }> {
    const response = await apiClient.post<ApiResponse<any>>(
      `/tickets/${ticketId}/attachments/presigned-url`,
      {
        fileName,
        contentType: mimeType,
      }
    );
    const data = response.data?.data || response.data;
    return {
      uploadUrl: data.uploadUrl,
      fileKey: data.s3Key || `attachments/${fileName}`,
    };
  },

  /**
   * Sube archivo binario directamente al bucket Amazon S3 vía PUT
   */
  async uploadFileToS3(uploadUrl: string, fileUri: string, mimeType: string): Promise<void> {
    if (Platform.OS === 'web') {
      const blob = await fetch(fileUri).then((r) => r.blob());
      await fetch(uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': mimeType },
        body: blob,
      });
    } else {
      await FileSystem.uploadAsync(uploadUrl, fileUri, {
        httpMethod: 'PUT',
        uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
        headers: {
          'Content-Type': mimeType || 'image/jpeg',
        },
      });
    }
  },

  /**
   * Registra una nueva incidencia técnica real en el backend REST de AWS
   */
  async createTicket(input: CreateTicketInput): Promise<Ticket> {
    const categoriaId = input.categoriaId || CATEGORY_MAP[input.categoria]?.id || 1;
    const prioridadId = input.prioridadId || PRIORITY_MAP[input.prioridad]?.id || 1;

    const payload = {
      clienteId: input.clienteId || 1,
      categoriaId,
      prioridadId,
      titulo: input.titulo,
      descripcion: input.descripcion,
      telefonoContacto: input.telefono,
      canalOrigen: 'MOBILE_APP',
    };

    const response = await apiClient.post<ApiResponse<any>>('/tickets', payload);
    const raw = response.data?.data || response.data;
    return mapDtoToTicket(raw);
  },

  /**
   * Elimina un ticket real en el backend REST de AWS
   */
  async deleteTicket(id: string): Promise<boolean> {
    await apiClient.delete(`/tickets/${id}`);
    return true;
  },
};
