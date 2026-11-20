import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Cloud, CloudOff } from 'lucide-react-native';

interface SyncStatusBadgeProps {
  syncedFirestore?: boolean;
  pendingAction?: 'NONE' | 'CREATE' | 'UPDATE' | 'DELETE';
}

export const SyncStatusBadge: React.FC<SyncStatusBadgeProps> = ({
  syncedFirestore = false,
  pendingAction = 'NONE',
}) => {
  const isSynced = syncedFirestore && pendingAction === 'NONE';

  if (isSynced) {
    return (
      <View style={[styles.badge, styles.synced]}>
        <Cloud size={10} color="#10B981" />
        <Text style={[styles.text, styles.syncedText]}>Firestore</Text>
      </View>
    );
  }

  return (
    <View style={[styles.badge, styles.pending]}>
      <CloudOff size={10} color="#F59E0B" />
      <Text style={[styles.text, styles.pendingText]}>SQLite Local</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    borderWidth: 1,
  },
  synced: {
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    borderColor: 'rgba(16, 185, 129, 0.3)',
  },
  pending: {
    backgroundColor: 'rgba(245, 158, 11, 0.12)',
    borderColor: 'rgba(245, 158, 11, 0.35)',
  },
  text: {
    fontSize: 9,
    fontWeight: '700',
  },
  syncedText: {
    color: '#34D399',
  },
  pendingText: {
    color: '#FBBF24',
  },
});
