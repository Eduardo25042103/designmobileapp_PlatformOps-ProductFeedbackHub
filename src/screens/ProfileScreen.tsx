import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import {
  ArrowLeft,
  Cloud,
  Database,
  Flame,
  Image as ImageIcon,
  LogOut,
  RefreshCw,
  Server,
  ShieldCheck,
  Wifi,
  WifiOff,
} from 'lucide-react-native';
import { useAuth } from '../context/AuthContext';
import { useTickets } from '../context/TicketContext';
import { useNetwork } from '../context/NetworkContext';
import { Button } from '../components/Button';

export const ProfileScreen: React.FC = () => {
  const navigation = useNavigation();
  const { user, logout, isFirebaseActive } = useAuth();
  const { syncStats, syncing, syncNow, lastUpdated } = useTickets();
  const { isOffline, connectionType } = useNetwork();
  const [loggingOut, setLoggingOut] = useState(false);

  const handleManualSync = async () => {
    if (isOffline) {
      Alert.alert(
        'Modo Sin Conexión',
        'No hay acceso a internet en este momento. Tus tickets permanecen seguros en SQLite y se sincronizarán automáticamente al reconectar.'
      );
      return;
    }

    const res = await syncNow();
    Alert.alert(
      res.success ? 'Sincronización Completada' : 'Sincronización Parcial',
      res.message
    );
  };

  const handleLogout = () => {
    Alert.alert(
      'Cerrar Sesión',
      '¿Deseas cerrar tu sesión de Firebase Authentication? Los datos locales en SQLite permanecerán almacenados en el dispositivo.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Cerrar Sesión',
          style: 'destructive',
          onPress: async () => {
            setLoggingOut(true);
            try {
              await logout();
            } finally {
              setLoggingOut(false);
            }
          },
        },
      ]
    );
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      {/* Top Header */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => navigation.goBack()}
          activeOpacity={0.7}
        >
          <ArrowLeft size={14} color="#818CF8" />
          <Text style={styles.backButtonText}>Volver</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Perfil & Sincronización</Text>
        <View style={{ width: 64 }} />
      </View>

      <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
        {/* Identity Card */}
        <View style={styles.profileCard}>
          <View style={styles.avatarLarge}>
            <Text style={styles.avatarText}>
              {user?.nombre ? user.nombre.charAt(0).toUpperCase() : 'U'}
            </Text>
          </View>
          <Text style={styles.fullName}>
            {user?.nombre} {user?.apellido || ''}
          </Text>
          <Text style={styles.emailText}>{user?.email}</Text>

          <View style={styles.providerPill}>
            <Flame size={13} color="#F59E0B" />
            <Text style={styles.providerText}>
              {isFirebaseActive
                ? 'Firebase Auth Activo'
                : 'Firebase Modo Local (Configura .env)'}
            </Text>
          </View>

          <View style={styles.metaGrid}>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Firebase UID:</Text>
              <Text style={styles.metaValue} numberOfLines={1}>
                {user?.firebaseUid || String(user?.id || '-')}
              </Text>
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Teléfono:</Text>
              <Text style={styles.metaValue}>
                {user?.telefono || 'No registrado'}
              </Text>
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Departamento:</Text>
              <Text style={styles.metaValue}>
                {user?.departamentoNombre || user?.departamento || 'TI & Operaciones'}
              </Text>
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Rol:</Text>
              <Text style={styles.metaValue}>
                {user?.rolNombre || user?.rol || 'Especialista'}
              </Text>
            </View>
          </View>
        </View>

        {/* Architecture & Connectivity Diagnostics */}
        <Text style={styles.sectionTitle}>ARQUITECTURA HÍBRIDA & ESTADO</Text>
        <View style={styles.card}>
          <View style={styles.diagRow}>
            <View style={styles.diagLeft}>
              {isOffline ? (
                <WifiOff size={16} color="#F59E0B" />
              ) : (
                <Wifi size={16} color="#10B981" />
              )}
              <Text style={styles.diagLabel}>Red Móvil</Text>
            </View>
            <Text
              style={[
                styles.diagValue,
                { color: isOffline ? '#F59E0B' : '#10B981' },
              ]}
            >
              {isOffline ? 'Sin Conexión (Offline)' : `Conectado (${connectionType})`}
            </Text>
          </View>

          <View style={styles.diagRow}>
            <View style={styles.diagLeft}>
              <Database size={16} color="#38BDF8" />
              <Text style={styles.diagLabel}>Persistencia Local</Text>
            </View>
            <Text style={styles.diagValue}>SQLite (opshub_local.db)</Text>
          </View>

          <View style={styles.diagRow}>
            <View style={styles.diagLeft}>
              <Cloud size={16} color="#F59E0B" />
              <Text style={styles.diagLabel}>Nube Firebase</Text>
            </View>
            <Text style={styles.diagValue}>Firestore (Datos + Base64)</Text>
          </View>

          <View style={[styles.diagRow, { borderBottomWidth: 0 }]}>
            <View style={styles.diagLeft}>
              <Server size={16} color="#818CF8" />
              <Text style={styles.diagLabel}>API REST Backend</Text>
            </View>
            <Text style={styles.diagValue}>AWS Lambda (.NET + RDS)</Text>
          </View>
        </View>

        {/* Sync Stats */}
        <Text style={styles.sectionTitle}>TELEMETRÍA DE SINCRONIZACIÓN</Text>
        <View style={styles.statsGrid}>
          <View style={styles.statBox}>
            <Database size={16} color="#38BDF8" />
            <Text style={styles.statNumber}>{syncStats.totalLocal}</Text>
            <Text style={styles.statLabel}>En SQLite</Text>
          </View>

          <View style={styles.statBox}>
            <Cloud size={16} color="#10B981" />
            <Text style={[styles.statNumber, { color: '#10B981' }]}>
              {syncStats.syncedFirestore}
            </Text>
            <Text style={styles.statLabel}>En Firestore</Text>
          </View>

          <View style={styles.statBox}>
            <ShieldCheck size={16} color="#F59E0B" />
            <Text style={[styles.statNumber, { color: '#F59E0B' }]}>
              {syncStats.pendingSync}
            </Text>
            <Text style={styles.statLabel}>Pendientes Sync</Text>
          </View>

          <View style={styles.statBox}>
            <ImageIcon size={16} color="#C084FC" />
            <Text style={[styles.statNumber, { color: '#C084FC' }]}>
              {syncStats.totalImagesBase64}
            </Text>
            <Text style={styles.statLabel}>Imágenes Base64</Text>
          </View>
        </View>

        <Text style={styles.lastSyncText}>Última sincronización: {lastUpdated}</Text>

        {/* Actions */}
        <Button
          title={syncing ? 'Sincronizando SQLite ↔ Firestore...' : 'Sincronizar Ahora'}
          onPress={handleManualSync}
          loading={syncing}
          icon={<RefreshCw size={15} color="#FFFFFF" />}
          style={{ marginTop: 12 }}
        />

        <Button
          title="Cerrar Sesión (Firebase Auth)"
          variant="danger"
          onPress={handleLogout}
          loading={loggingOut}
          icon={<LogOut size={15} color="#EF4444" />}
          style={{ marginTop: 12 }}
        />
      </ScrollView>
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
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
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
  headerTitle: {
    color: '#F8FAFC',
    fontSize: 15,
    fontWeight: '700',
  },
  container: {
    padding: 16,
    paddingBottom: 40,
  },
  profileCard: {
    backgroundColor: '#1E293B',
    borderRadius: 14,
    padding: 20,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#334155',
    marginBottom: 20,
  },
  avatarLarge: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#6366F1',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  avatarText: {
    color: '#FFFFFF',
    fontSize: 26,
    fontWeight: '800',
  },
  fullName: {
    color: '#F8FAFC',
    fontSize: 18,
    fontWeight: '700',
  },
  emailText: {
    color: '#94A3B8',
    fontSize: 13,
    marginTop: 2,
  },
  providerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(245, 158, 11, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.35)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    marginTop: 10,
  },
  providerText: {
    color: '#FBBF24',
    fontSize: 11,
    fontWeight: '700',
  },
  metaGrid: {
    width: '100%',
    backgroundColor: '#0F172A',
    borderRadius: 10,
    padding: 12,
    marginTop: 16,
    borderWidth: 1,
    borderColor: '#334155',
    gap: 8,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 10,
  },
  metaLabel: {
    color: '#64748B',
    fontSize: 12,
  },
  metaValue: {
    color: '#E2E8F0',
    fontSize: 12,
    fontWeight: '600',
    flexShrink: 1,
    textAlign: 'right',
  },
  sectionTitle: {
    color: '#94A3B8',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
    marginBottom: 10,
    marginTop: 4,
  },
  card: {
    backgroundColor: '#1E293B',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: '#334155',
    marginBottom: 20,
  },
  diagRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(51, 65, 85, 0.6)',
  },
  diagLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  diagLabel: {
    color: '#CBD5E1',
    fontSize: 13,
    fontWeight: '500',
  },
  diagValue: {
    color: '#F8FAFC',
    fontSize: 12,
    fontWeight: '700',
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 10,
  },
  statBox: {
    width: '48%',
    backgroundColor: '#1E293B',
    borderRadius: 10,
    padding: 14,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#334155',
    gap: 4,
  },
  statNumber: {
    color: '#F8FAFC',
    fontSize: 22,
    fontWeight: '800',
  },
  statLabel: {
    color: '#94A3B8',
    fontSize: 11,
  },
  lastSyncText: {
    color: '#64748B',
    fontSize: 11,
    textAlign: 'center',
    marginBottom: 4,
  },
});
