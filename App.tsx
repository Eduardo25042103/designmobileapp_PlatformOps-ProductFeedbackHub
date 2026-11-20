import React, { useEffect } from 'react';
import { View, StyleSheet } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NetworkProvider } from './src/context/NetworkContext';
import { AuthProvider } from './src/context/AuthContext';
import { TicketProvider } from './src/context/TicketContext';
import { RootNavigator } from './src/navigation/RootNavigator';
import { initDatabase } from './src/database/sqlite';

export default function App() {
  useEffect(() => {
    initDatabase().catch((err) => {
      console.warn('[SQLite] Error al inicializar base de datos local:', err);
    });
  }, []);

  return (
    <View style={styles.container}>
      <SafeAreaProvider style={styles.container}>
        <StatusBar style="light" />
        <NetworkProvider>
          <AuthProvider>
            <TicketProvider>
              <RootNavigator />
            </TicketProvider>
          </AuthProvider>
        </NetworkProvider>
      </SafeAreaProvider>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0F172A',
  },
});
