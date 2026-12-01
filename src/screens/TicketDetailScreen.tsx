import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Modal,
  Image,
  Alert,
  TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRoute, useNavigation, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { ArrowLeft, ArrowRight, Cloud, Paperclip, Phone, RefreshCw, Trash2, TriangleAlert, Zap } from 'lucide-react-native';
import { AppStackParamList } from '../types/navigation';
import { Ticket, TicketStatus } from '../types/ticket';
import { useTickets } from '../context/TicketContext';
import { useNetwork } from '../context/NetworkContext';
import { PriorityBadge } from '../components/PriorityBadge';
import { StatusBadge } from '../components/StatusBadge';
import { SyncStatusBadge } from '../components/SyncStatusBadge';
import { Button } from '../components/Button';

type TicketDetailRouteProp = RouteProp<AppStackParamList, 'TicketDetail'>;
type TicketDetailNavProp = NativeStackNavigationProp<AppStackParamList, 'TicketDetail'>;

export const TicketDetailScreen: React.FC = () => {
  const route = useRoute<TicketDetailRouteProp>();
  const navigation = useNavigation<TicketDetailNavProp>();
  const { ticketId } = route.params;

  const {
    getTicketById,
    updateTicket,
    deleteTicket,
    simulateExternalConflict,
    refreshTickets,
    syncSingleTicket,
    syncing,
  } = useTickets();
  const { isOffline } = useNetwork();

  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [selectedStatus, setSelectedStatus] = useState<TicketStatus | null>(null);
  const [newComment, setNewComment] = useState('');

  // Estados para Demostración del Bloqueo Optimista (HTTP 409)
  const [showConflictModal, setShowConflictModal] = useState(false);
  const [conflictServerVersion, setConflictServerVersion] = useState<number>(2);

  const fetchTicket = () => {
    setLoading(true);
    const found = getTicketById(ticketId);
    if (found) {
      setTicket(found);
      setSelectedStatus(found.estado);
    }
    setLoading(false);
  };

  useEffect(() => {
    fetchTicket();
  }, [ticketId, getTicketById]);

  // Guardar cambios aplicando la validación de versión (Optimistic Locking)
  const handleSaveChanges = async () => {
    if (!ticket) return;

    setSaving(true);
    try {
      const updated = await updateTicket(ticket.localUuid || ticket.id, {
        estado: selectedStatus || ticket.estado,
        version: ticket.version,
        nuevoComentario: newComment.trim() || undefined,
      });

      setTicket(updated);
      setSelectedStatus(updated.estado);
      setNewComment('');
      Alert.alert('Éxito', `Ticket ${ticket.codigo} actualizado a v${updated.version}`);
    } catch (err: any) {
      // Capturamos el error 409 (Conflicto de Concurrencia)
      if (err.response?.status === 409 || err.message?.includes('409')) {
        const sVersion = err.response?.data?.serverVersion || ticket.version + 1;
        setConflictServerVersion(sVersion);
        setShowConflictModal(true);
      } else {
        Alert.alert('Error al guardar', err.message || 'Error en el servidor');
      }
    } finally {
      setSaving(false);
    }
  };

  // Eliminar ticket con confirmación obligatoria mediante Alert
  const handleDeleteTicket = () => {
    if (!ticket) return;

    Alert.alert(
      'Eliminar Incidencia',
      `¿Estás seguro de que deseas eliminar permanentemente el ticket ${ticket.codigo}? Esta acción no se puede deshacer.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Eliminar Registro',
          style: 'destructive',
          onPress: async () => {
            setDeleting(true);
            try {
              await deleteTicket(ticket.localUuid || ticket.id);
              Alert.alert('Incidencia Eliminada', `El ticket ${ticket.codigo} ha sido eliminado.`);
              navigation.goBack();
            } catch (err: any) {
              Alert.alert('Error', err.message || 'No fue posible eliminar la incidencia.');
            } finally {
              setDeleting(false);
            }
          },
        },
      ]
    );
  };

  // Simulación para fines académicos: Otro usuario modifica el ticket remotamente
  const handleSimulateExternalConflict = async () => {
    if (!ticket) return;
    const newServerVer = await simulateExternalConflict(ticket.localUuid || ticket.id);
    Alert.alert(
      'Simulación Ejecutada',
      `Otro desarrollador acaba de guardar cambios en este ticket desde otro equipo.\n\n` +
        `• Versión en Servidor: v${newServerVer}\n` +
        `• Versión en tu teléfono: v${ticket.version}\n\n` +
        `Ahora presiona "Guardar Cambios" para ver la respuesta HTTP 409 (Conflicto).`
    );
  };

  if (loading || !ticket) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color="#6366F1" />
          <Text style={styles.loadingText}>Cargando detalle del incidente...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      {/* Top Header */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => navigation.goBack()}
        >
          <ArrowLeft size={13} color="#818CF8" />
          <Text style={styles.backButtonText}>Volver</Text>
        </TouchableOpacity>

        <View style={[styles.headerRight, { gap: 8 }]}>
          <SyncStatusBadge
            syncedFirestore={ticket.syncedFirestore}
            pendingAction={ticket.pendingAction}
          />
          <View style={styles.versionBadge}>
            <Text style={styles.versionBadgeText}>Versión: v{ticket.version}</Text>
          </View>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
        {/* Ticket Header Card */}
        <View style={styles.ticketCard}>
          <View style={styles.badgeRow}>
            <Text style={styles.ticketCode}>{ticket.codigo}</Text>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              <PriorityBadge priority={ticket.prioridad} />
              <StatusBadge status={ticket.estado} />
            </View>
          </View>

          <Text style={styles.ticketTitle}>{ticket.titulo}</Text>

          {/* Metadata Grid */}
          <View style={styles.metaBox}>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Cliente SaaS:</Text>
              <Text style={styles.metaValue}>
                {ticket.clienteNombre} ({ticket.clientePlan})
              </Text>
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Teléfono Contacto:</Text>
              <Text style={styles.metaValue}>{ticket.telefono}</Text>
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Categoría:</Text>
              <Text style={styles.metaValue}>{ticket.categoria}</Text>
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Asignado a:</Text>
              <Text style={styles.metaValue}>{ticket.asignadoA || 'Sin asignar'}</Text>
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Reportado por:</Text>
              <Text style={styles.metaValue}>{ticket.reportadoPor}</Text>
            </View>
          </View>
        </View>

        {/* Description & Logs */}
        <View style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>DESCRIPCIÓN TÉCNICA</Text>
          <Text style={styles.descriptionText}>{ticket.descripcion}</Text>

          {ticket.logsError && (
            <View style={styles.logContainer}>
              <Text style={styles.logTitle}>TRAZADO DE LOGS (AWS CloudWatch)</Text>
              <Text style={styles.logContent}>{ticket.logsError}</Text>
            </View>
          )}
        </View>

        {/* Attachments Section (Firestore Base64 / S3 Preview) */}
        {ticket.adjuntos.length > 0 && (
          <View style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>
              {(ticket.adjuntos[0].base64DataUri || ticket.adjuntos[0].url?.startsWith('data:image'))
                ? 'EVIDENCIA ADJUNTA (FIREBASE FIRESTORE • BASE64)'
                : 'CAPTURA ADJUNTA (AMAZON S3)'}
            </Text>
            <View style={styles.attachmentBox}>
              <Image
                source={{ uri: ticket.adjuntos[0].base64DataUri || ticket.adjuntos[0].url }}
                style={styles.attachmentImage}
                resizeMode="cover"
              />
              <View style={styles.attachmentFooter}>
                <View style={styles.attachmentNameRow}>
                  <Paperclip size={13} color="#94A3B8" />
                  <Text style={styles.attachmentName} numberOfLines={1}>
                    {ticket.adjuntos[0].nombreArchivo}
                  </Text>
                </View>
                <Text style={styles.attachmentSize}>
                  {Math.max(1, Math.round((ticket.adjuntos[0].tamanoBytes || 0) / 1024))} KB •{' '}
                  {(ticket.adjuntos[0].base64DataUri || ticket.adjuntos[0].url?.startsWith('data:image'))
                    ? 'Base64 Comprimido'
                    : 'URL Prefirmada'}
                </Text>
              </View>
            </View>
          </View>
        )}

        {/* Change Status Segmented Control */}
        <View style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>CAMBIAR ESTADO OPERATIVO</Text>
          <View style={styles.statusGrid}>
            {(['EN_DIAGNOSTICO', 'EN_DESARROLLO', 'EN_QA', 'RESUELTO'] as TicketStatus[]).map(
              (st) => {
                const isSelected = selectedStatus === st;
                return (
                  <TouchableOpacity
                    key={st}
                    style={[styles.statusOption, isSelected && styles.statusOptionSelected]}
                    onPress={() => setSelectedStatus(st)}
                  >
                    <Text
                      style={[
                        styles.statusOptionText,
                        isSelected && styles.statusOptionTextSelected,
                      ]}
                    >
                      {st.replace('_', ' ')}
                    </Text>
                  </TouchableOpacity>
                );
              }
            )}
          </View>

          {/* Add comment */}
          <Text style={[styles.sectionTitle, { marginTop: 14 }]}>
            AGREGAR NOTA TÉCNICA AL TICKET
          </Text>
          <TextInput
            style={styles.commentInput}
            placeholder="Escribe una observación para Soporte / TI..."
            placeholderTextColor="#64748B"
            multiline
            numberOfLines={3}
            value={newComment}
            onChangeText={setNewComment}
          />

          {/* Save Action */}
          <Button
            title="Guardar Cambios (Control de Versión)"
            onPress={handleSaveChanges}
            loading={saving}
            style={{ marginTop: 12 }}
          />

          {/* Sincronización manual a Firestore si quedó pendiente offline */}
          {(!ticket.syncedFirestore || (ticket.pendingAction && ticket.pendingAction !== 'NONE')) && (
            <Button
              title={
                isOffline
                  ? 'Pendiente de red (SQLite Local)'
                  : 'Sincronizar Ticket con Firestore'
              }
              variant="secondary"
              icon={<Cloud size={15} color="#34D399" />}
              disabled={isOffline}
              loading={syncing}
              onPress={async () => {
                const ok = await syncSingleTicket(ticket.localUuid || ticket.id);
                if (ok) {
                  fetchTicket();
                  Alert.alert('Sincronizado', 'Ticket y evidencia Base64 replicados en Cloud Firestore.');
                }
              }}
              style={{ marginTop: 10 }}
            />
          )}

          {/* Delete Action (CRUD: Eliminar con Confirmación) */}
          <Button
            title="Eliminar Incidencia"
            variant="danger"
            icon={<Trash2 size={15} color="#EF4444" />}
            onPress={handleDeleteTicket}
            loading={deleting}
            style={{ marginTop: 10 }}
          />

          {/* Simulator Button for Evaluation Demo */}
          <TouchableOpacity
            style={styles.simulateConflictBtn}
            activeOpacity={0.8}
            onPress={handleSimulateExternalConflict}
          >
            <Zap size={14} color="#F59E0B" />
            <Text style={styles.simulateConflictText}>
              Simular Modificación Externa (Probar Conflicto 409)
            </Text>
          </TouchableOpacity>
        </View>

        {/* Discussion Thread */}
        <View style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>
            HISTORIAL DE DISCUSIÓN ({ticket.comentarios.length})
          </Text>
          {ticket.comentarios.map((c) => (
            <View key={c.id} style={styles.commentItem}>
              <View style={styles.commentHeader}>
                <Text style={styles.commentAuthor}>{c.autorNombre}</Text>
                <Text style={styles.commentDept}>[{c.autorDepartamento}]</Text>
                <Text style={styles.commentTime}>{c.createdAt}</Text>
              </View>
              <Text style={styles.commentBody}>{c.contenido}</Text>
            </View>
          ))}
        </View>
      </ScrollView>

      {/* ========================================================================= */}
      {/* MODAL DE DEMOSTRACIÓN DE BLOQUEO OPTIMISTA (HTTP 409 CONFLICT)            */}
      {/* ========================================================================= */}
      <Modal
        visible={showConflictModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowConflictModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.conflictCard}>
            <View style={styles.conflictIconCircle}>
              <TriangleAlert size={28} color="#F59E0B" />
            </View>

            <Text style={styles.conflictTitle}>
              Incidencia Actualizada
            </Text>

            <Text style={styles.conflictBody}>
              Otro colaborador acaba de actualizar este ticket mientras lo editabas.
              Recarga los datos para ver la información más reciente.
            </Text>

            <View style={styles.versionComparison}>
              <View style={styles.versionBox}>
                <Text style={styles.versionBoxLabel}>TU VERSIÓN</Text>
                <Text style={[styles.versionBoxVal, { color: '#EF4444' }]}>
                  v{ticket.version}
                </Text>
              </View>
              <ArrowRight size={18} color="#64748B" />
              <View style={styles.versionBox}>
                <Text style={styles.versionBoxLabel}>ACTUAL</Text>
                <Text style={[styles.versionBoxVal, { color: '#10B981' }]}>
                  v{conflictServerVersion}
                </Text>
              </View>
            </View>

            <Button
              title="Recargar y Ver Cambios"
              icon={<RefreshCw size={15} color="#FFFFFF" />}
              onPress={async () => {
                setShowConflictModal(false);
                await refreshTickets();
                fetchTicket();
              }}
              style={{ width: '100%', marginTop: 12 }}
            />
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#0F172A',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#1E293B',
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 6,
    paddingHorizontal: 10,
    backgroundColor: '#1E293B',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#334155',
  },
  backButtonText: {
    color: '#818CF8',
    fontSize: 12,
    fontWeight: '600',
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  versionBadge: {
    backgroundColor: 'rgba(99, 102, 241, 0.15)',
    borderWidth: 1,
    borderColor: '#6366F1',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 9999,
  },
  versionBadgeText: {
    color: '#818CF8',
    fontSize: 11,
    fontWeight: '700',
  },
  container: {
    padding: 20,
    paddingBottom: 40,
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    color: '#94A3B8',
    marginTop: 12,
    fontSize: 13,
  },
  ticketCard: {
    backgroundColor: '#1E293B',
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: '#334155',
    marginBottom: 16,
  },
  badgeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  ticketCode: {
    fontFamily: 'monospace',
    color: '#38BDF8',
    fontSize: 14,
    fontWeight: '700',
  },
  ticketTitle: {
    color: '#F8FAFC',
    fontSize: 16,
    fontWeight: '700',
    lineHeight: 22,
    marginBottom: 14,
  },
  metaBox: {
    backgroundColor: '#0F172A',
    borderRadius: 8,
    padding: 12,
    gap: 6,
    borderWidth: 1,
    borderColor: '#334155',
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  metaLabel: {
    color: '#64748B',
    fontSize: 12,
  },
  metaValue: {
    color: '#CBD5E1',
    fontSize: 12,
    fontWeight: '600',
  },
  sectionCard: {
    backgroundColor: '#1E293B',
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: '#334155',
    marginBottom: 16,
  },
  sectionTitle: {
    color: '#94A3B8',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
    marginBottom: 10,
  },
  descriptionText: {
    color: '#CBD5E1',
    fontSize: 13,
    lineHeight: 20,
  },
  logContainer: {
    backgroundColor: '#080D1A',
    borderRadius: 8,
    padding: 12,
    marginTop: 12,
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.2)',
  },
  logTitle: {
    color: '#EF4444',
    fontSize: 10,
    fontWeight: '700',
    marginBottom: 6,
    fontFamily: 'monospace',
  },
  logContent: {
    color: '#94A3B8',
    fontFamily: 'monospace',
    fontSize: 10,
    lineHeight: 15,
  },
  attachmentBox: {
    borderRadius: 8,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#334155',
    backgroundColor: '#0F172A',
  },
  attachmentImage: {
    width: '100%',
    height: 160,
  },
  attachmentFooter: {
    padding: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  attachmentNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
    marginRight: 8,
  },
  attachmentName: {
    color: '#F8FAFC',
    fontSize: 12,
    fontWeight: '500',
  },
  attachmentSize: {
    color: '#64748B',
    fontSize: 10,
  },
  statusGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  statusOption: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 6,
    backgroundColor: '#0F172A',
    borderWidth: 1,
    borderColor: '#334155',
  },
  statusOptionSelected: {
    borderColor: '#6366F1',
    backgroundColor: 'rgba(99, 102, 241, 0.2)',
  },
  statusOptionText: {
    color: '#94A3B8',
    fontSize: 11,
    fontWeight: '600',
  },
  statusOptionTextSelected: {
    color: '#818CF8',
  },
  commentInput: {
    backgroundColor: '#0F172A',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#334155',
    padding: 12,
    color: '#F8FAFC',
    fontSize: 13,
    textAlignVertical: 'top',
    minHeight: 70,
  },
  simulateConflictBtn: {
    marginTop: 12,
    backgroundColor: 'rgba(239, 68, 68, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.3)',
    borderRadius: 8,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  simulateConflictText: {
    color: '#F87171',
    fontSize: 12,
    fontWeight: '600',
  },
  commentItem: {
    borderBottomWidth: 1,
    borderBottomColor: '#334155',
    paddingVertical: 10,
  },
  commentHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  commentAuthor: {
    color: '#F8FAFC',
    fontSize: 12,
    fontWeight: '700',
  },
  commentDept: {
    color: '#06B6D4',
    fontSize: 10,
    fontWeight: '600',
  },
  commentTime: {
    color: '#64748B',
    fontSize: 10,
    marginLeft: 'auto',
  },
  commentBody: {
    color: '#CBD5E1',
    fontSize: 12,
    lineHeight: 18,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.8)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  conflictCard: {
    backgroundColor: '#1E293B',
    borderRadius: 16,
    padding: 22,
    width: '100%',
    maxWidth: 360,
    borderWidth: 1,
    borderColor: '#EF4444',
    alignItems: 'center',
  },
  conflictIconCircle: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  conflictTitle: {
    color: '#EF4444',
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 8,
  },
  conflictBody: {
    color: '#CBD5E1',
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: 16,
  },
  versionComparison: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    backgroundColor: '#0F172A',
    borderRadius: 8,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: '#334155',
    marginBottom: 12,
    width: '100%',
  },
  versionBox: {
    alignItems: 'center',
  },
  versionBoxLabel: {
    fontSize: 9,
    fontWeight: '700',
    color: '#64748B',
    marginBottom: 2,
  },
  versionBoxVal: {
    fontSize: 18,
    fontWeight: '700',
    fontFamily: 'monospace',
  },
  conflictHint: {
    color: '#94A3B8',
    fontSize: 11,
    textAlign: 'center',
    marginBottom: 18,
  },
});
