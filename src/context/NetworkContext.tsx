import React, { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import NetInfo, { NetInfoState } from '@react-native-community/netinfo';

interface NetworkContextType {
  isConnected: boolean;
  isInternetReachable: boolean | null;
  isOffline: boolean;
  connectionType: string;
  refreshNetwork: () => Promise<void>;
}

const NetworkContext = createContext<NetworkContextType>({
  isConnected: true,
  isInternetReachable: true,
  isOffline: false,
  connectionType: 'unknown',
  refreshNetwork: async () => {},
});

export const NetworkProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [isConnected, setIsConnected] = useState<boolean>(true);
  const [isInternetReachable, setIsInternetReachable] = useState<boolean | null>(true);
  const [connectionType, setConnectionType] = useState<string>('unknown');

  const applyState = (state: NetInfoState) => {
    setIsConnected(Boolean(state.isConnected));
    setIsInternetReachable(state.isInternetReachable);
    setConnectionType(state.type || 'unknown');
  };

  useEffect(() => {
    NetInfo.fetch().then(applyState);
    const unsubscribe = NetInfo.addEventListener(applyState);
    return () => unsubscribe();
  }, []);

  const refreshNetwork = async () => {
    const state = await NetInfo.fetch();
    applyState(state);
  };

  const isOffline = !isConnected || isInternetReachable === false;

  return (
    <NetworkContext.Provider
      value={{
        isConnected,
        isInternetReachable,
        isOffline,
        connectionType,
        refreshNetwork,
      }}
    >
      {children}
    </NetworkContext.Provider>
  );
};

export const useNetwork = (): NetworkContextType => useContext(NetworkContext);
