import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Wifi, WifiOff, RefreshCw } from 'lucide-react-native';
import { useNetwork } from '../context/NetworkContext';
import { useTickets } from '../context/TicketContext';

export const ConnectionBanner: React.FC = () => {
  const { isOffline } = useNetwork();
  const { syncStats, syncing, syncNow } = useTickets();

  if (isOffline) {
    return (
      <View style={[styles.banner, styles.offlineBanner]}>
        <View style={styles.leftRow}>
          <WifiOff size={14} color="#F59E0B" />
          <Text style={styles.offlineText}>
            Modo Offline • Guardando en SQLite
            {syncStats.pendingSync > 0 ? ` (${syncStats.pendingSync} pendientes)` : ''}
          </Text>
        </View>
      </View>
    );
  }

  if (syncStats.pendingSync > 0) {
    return (
      <View style={[styles.banner, styles.pendingBanner]}>
        <View style={styles.leftRow}>
          <Wifi size={14} color="#38BDF8" />
          <Text style={styles.pendingText}>
            {syncStats.pendingSync} cambio{syncStats.pendingSync > 1 ? 's' : ''} SQLite pendiente
            {syncStats.pendingSync > 1 ? 's' : ''} de Firestore
          </Text>
        </View>
        <TouchableOpacity
          style={styles.syncBtn}
          onPress={() => syncNow()}
          disabled={syncing}
          activeOpacity={0.75}
        >
          {syncing ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <>
              <RefreshCw size={12} color="#FFFFFF" />
              <Text style={styles.syncBtnText}>Sincronizar</Text>
            </>
          )}
        </TouchableOpacity>
      </View>
    );
  }

  return null;
};

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  leftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  offlineBanner: {
    backgroundColor: 'rgba(245, 158, 11, 0.12)',
    borderBottomColor: 'rgba(245, 158, 11, 0.3)',
  },
  offlineText: {
    color: '#FBBF24',
    fontSize: 11,
    fontWeight: '600',
    flex: 1,
  },
  pendingBanner: {
    backgroundColor: 'rgba(56, 189, 248, 0.1)',
    borderBottomColor: 'rgba(56, 189, 248, 0.25)',
  },
  pendingText: {
    color: '#7DD3FC',
    fontSize: 11,
    fontWeight: '600',
    flex: 1,
  },
  syncBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#6366F1',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  syncBtnText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
});
