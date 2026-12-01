import React, { createContext, useContext, useState, useEffect, useRef, ReactNode } from 'react';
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
  // Evita que onAuthStateChanged pise el perfil durante login() o register() antes de guardar en Firestore
  const authActionInProgressRef = useRef<boolean>(false);

  useEffect(() => {
    let unsubscribe: (() => void) | null = null;

    const bootstrapAsync = async () => {
      try {
        // 1. Restaurar sesión cacheada de forma inmediata para soporte offline
        const savedToken = await storage.getToken();
        const savedUser = await storage.getUser();
        if (savedToken && savedUser) {
          setToken(savedToken);
          setUser(savedUser);
        }

        // 2. Suscribirse al observador oficial de Firebase Authentication
        if (isFirebaseConfigured()) {
          unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
            // Si login() o register() está en curso, esperar a que termine de guardar/leer Firestore
            if (authActionInProgressRef.current) {
              return;
            }

            if (fbUser) {
              try {
                const idToken = await fbUser.getIdToken();
                const { user: appUser } = await buildAppUserFromFirebase(fbUser);
                setToken(idToken);
                setUser(appUser);
                await storage.saveToken(idToken);
                await storage.saveUser(appUser);
              } catch (err) {
                console.warn('[FirebaseAuth] No se pudo refrescar perfil en vivo:', err);
              }
            } else {
              setToken(null);
              setUser(null);
              await storage.removeToken();
              await storage.removeUser();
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
    authActionInProgressRef.current = true;
    setIsLoading(true);
    try {
      const response = await firebaseAuthService.login(credentials);
      setUser(response.user);
      setToken(response.token);
      await storage.saveToken(response.token);
      await storage.saveUser(response.user);
    } finally {
      authActionInProgressRef.current = false;
      setIsLoading(false);
    }
  };

  const register = async (data: RegisterData) => {
    authActionInProgressRef.current = true;
    setIsLoading(true);
    try {
      const response = await firebaseAuthService.register(data);
      setUser(response.user);
      setToken(response.token);
      await storage.saveToken(response.token);
      await storage.saveUser(response.user);
    } finally {
      authActionInProgressRef.current = false;
      setIsLoading(false);
    }
  };

  const logout = async () => {
    authActionInProgressRef.current = true;
    setIsLoading(true);
    try {
      await firebaseAuthService.logout();
      setUser(null);
      setToken(null);
      await storage.removeToken();
      await storage.removeUser();
    } finally {
      authActionInProgressRef.current = false;
      setIsLoading(false);
    }
  };

  const refreshProfile = async () => {
    try {
      if (isFirebaseConfigured() && auth.currentUser) {
        const idToken = await auth.currentUser.getIdToken(true);
        const { user: appUser } = await buildAppUserFromFirebase(auth.currentUser);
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
