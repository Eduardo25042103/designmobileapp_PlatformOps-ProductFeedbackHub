import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { User, LoginCredentials, RegisterData } from '../types/auth';
import { auth, isFirebaseConfigured } from '../config/firebase';
import {
  firebaseAuthService,
  buildAppUserFromFirebase,
} from '../services/firebaseAuthService';
import { storage } from '../utils/storage';

interface AuthContextType {
  user: User | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  isFirebaseActive: boolean;
  login: (credentials: LoginCredentials) => Promise<void>;
  register: (data: RegisterData) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  useEffect(() => {
    let unsubscribe: (() => void) | null = null;

    const bootstrapAsync = async () => {
      try {
        // 1. Restaurar sesión cacheada de forma inmediata para arranque rápido / offline
        const savedToken = await storage.getToken();
        const savedUser = await storage.getUser();
        if (savedToken && savedUser) {
          setToken(savedToken);
          setUser(savedUser);
        }

        // 2. Suscribirse al observador oficial de Firebase Authentication
        if (isFirebaseConfigured()) {
          unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
            if (fbUser) {
              try {
                const idToken = await fbUser.getIdToken();
                const appUser = await buildAppUserFromFirebase(fbUser);
                setToken(idToken);
                setUser(appUser);
                await storage.saveToken(idToken);
                await storage.saveUser(appUser);
              } catch (err) {
                console.warn('[FirebaseAuth] No se pudo refrescar perfil en vivo:', err);
              }
            } else {
              // Solo limpiar si no hay sesión demo offline guardada
              const currentSaved = await storage.getUser();
              if (!currentSaved || currentSaved.authProvider === 'firebase') {
                setToken(null);
                setUser(null);
                await storage.removeToken();
                await storage.removeUser();
              }
            }
            setIsLoading(false);
          });
        } else {
          setIsLoading(false);
        }
      } catch (e) {
        console.warn('[AuthContext] Fallo al restaurar sesión:', e);
        setIsLoading(false);
      }
    };

    bootstrapAsync();

    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, []);

  const login = async (credentials: LoginCredentials) => {
    setIsLoading(true);
    try {
      const response = await firebaseAuthService.login(credentials);
      setUser(response.user);
      setToken(response.token);
      await storage.saveToken(response.token);
      await storage.saveUser(response.user);
    } finally {
      setIsLoading(false);
    }
  };

  const register = async (data: RegisterData) => {
    setIsLoading(true);
    try {
      const response = await firebaseAuthService.register(data);
      setUser(response.user);
      setToken(response.token);
      await storage.saveToken(response.token);
      await storage.saveUser(response.user);
    } finally {
      setIsLoading(false);
    }
  };

  const logout = async () => {
    setIsLoading(true);
    try {
      await firebaseAuthService.logout();
      setUser(null);
      setToken(null);
      await storage.removeToken();
      await storage.removeUser();
    } finally {
      setIsLoading(false);
    }
  };

  const refreshProfile = async () => {
    try {
      if (isFirebaseConfigured() && auth.currentUser) {
        const idToken = await auth.currentUser.getIdToken(true);
        const appUser = await buildAppUserFromFirebase(auth.currentUser);
        setToken(idToken);
        setUser(appUser);
        await storage.saveToken(idToken);
        await storage.saveUser(appUser);
      }
    } catch (e) {
      console.warn('[AuthContext] Error al refrescar perfil Firebase:', e);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isAuthenticated: !!token && !!user,
        isLoading,
        isFirebaseActive: isFirebaseConfigured(),
        login,
        register,
        logout,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth debe usarse dentro de un AuthProvider');
  }
  return context;
};
