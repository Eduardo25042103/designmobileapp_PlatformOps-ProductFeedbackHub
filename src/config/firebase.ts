import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import {
  initializeAuth,
  getAuth,
  Auth,
  // @ts-ignore - Exported at runtime by Metro in React Native platform build
  getReactNativePersistence,
} from 'firebase/auth';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getFirestore, Firestore } from 'firebase/firestore';
import { Platform } from 'react-native';

export const firebaseConfig = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY || '',
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN || '',
  databaseURL: process.env.EXPO_PUBLIC_FIREBASE_DATABASE_URL || '',
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID || '',
  storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET || '',
  messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || '',
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID || '',
  measurementId: process.env.EXPO_PUBLIC_FIREBASE_MEASUREMENT_ID || '',
};

/**
 * Indica si las variables de entorno reales de Firebase Console están configuradas.
 */
export const isFirebaseConfigured = (): boolean => {
  return Boolean(
    firebaseConfig.apiKey &&
      firebaseConfig.projectId &&
      firebaseConfig.appId &&
      !firebaseConfig.apiKey.includes('TU_API_KEY')
  );
};

// Inicialización segura con valores placeholder solo para evitar crash si falta .env
const safeConfig = isFirebaseConfigured()
  ? firebaseConfig
  : {
      apiKey: 'AIzaSyPlaceholderKeyPlatformOpsHub',
      authDomain: 'platformops-hub-demo.firebaseapp.com',
      projectId: 'platformops-hub-demo',
      storageBucket: 'platformops-hub-demo.appspot.com',
      messagingSenderId: '000000000000',
      appId: '1:000000000000:android:0000000000000000',
    };

let app: FirebaseApp;
if (!getApps().length) {
  app = initializeApp(safeConfig);
} else {
  app = getApp();
}

// Auth con persistencia nativa en AsyncStorage para React Native
let auth: Auth;
try {
  if (Platform.OS !== 'web' && typeof getReactNativePersistence === 'function') {
    auth = initializeAuth(app, {
      persistence: getReactNativePersistence(AsyncStorage),
    });
  } else {
    auth = getAuth(app);
  }
} catch {
  auth = getAuth(app);
}

// Cloud Firestore (almacena perfiles de usuario, tickets clave e imágenes Base64 comprimidas)
const firestore: Firestore = getFirestore(app);

export { app, auth, firestore };
