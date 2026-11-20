import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  updateProfile,
  User as FirebaseUser,
} from 'firebase/auth';
import { auth, isFirebaseConfigured } from '../config/firebase';
import { DEMO_USERS } from '../api/authApi';
import { firestoreService } from './firestoreService';
import { AuthResponse, LoginCredentials, RegisterData, User } from '../types/auth';

const DEPT_MAP: Record<number, { codigo: string; nombre: string }> = {
  1: { codigo: 'SOPORTE', nombre: 'Soporte Técnico' },
  2: { codigo: 'TI_DESARROLLO', nombre: 'TI & Desarrollo' },
  3: { codigo: 'VENTAS', nombre: 'Ventas Corporativas' },
  4: { codigo: 'MARKETING', nombre: 'Marketing & Producto' },
  5: { codigo: 'OPS', nombre: 'Operaciones & SRE' },
};

/**
 * Convierte errores de Firebase Auth a mensajes claros en español
 */
export function mapFirebaseAuthError(error: any): string {
  const code = error?.code || '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Correo o contraseña incorrectos en Firebase Authentication.';
    case 'auth/email-already-in-use':
      return 'Este correo electrónico ya se encuentra registrado en Firebase.';
    case 'auth/invalid-email':
      return 'El formato del correo electrónico no es válido.';
    case 'auth/weak-password':
      return 'La contraseña debe tener al menos 6 caracteres.';
    case 'auth/too-many-requests':
      return 'Demasiados intentos fallidos. Espera unos minutos e intenta nuevamente.';
    case 'auth/network-request-failed':
      return 'Sin conexión a internet para validar con Firebase Authentication.';
    default:
      return error?.message || 'Error al autenticar con Firebase.';
  }
}

/**
 * Construye el objeto User de PlatformOps a partir del usuario de Firebase + perfil en Firestore
 */
export async function buildAppUserFromFirebase(fbUser: FirebaseUser): Promise<User> {
  const email = fbUser.email || '';
  const normEmail = email.toLowerCase();

  // 1. Buscar perfil enriquecido en Cloud Firestore (colección `usuarios`)
  const fsProfile = await firestoreService.getUserProfile(fbUser.uid);

  // 2. Verificar si coincide con algún rol corporativo predefinido
  const matchedDemo = Object.values(DEMO_USERS).find(
    (u) => u.email.toLowerCase() === normEmail
  );

  const displayNameParts = (fbUser.displayName || '').trim().split(' ');
  const fallbackNombre =
    displayNameParts[0] || matchedDemo?.nombre || email.split('@')[0] || 'Usuario';
  const fallbackApellido =
    displayNameParts.slice(1).join(' ') || matchedDemo?.apellido || '';

  return {
    id: fsProfile?.id || matchedDemo?.id || fbUser.uid,
    firebaseUid: fbUser.uid,
    email,
    nombre: fsProfile?.nombre || fallbackNombre,
    apellido: fsProfile?.apellido ?? fallbackApellido,
    telefono: fsProfile?.telefono || matchedDemo?.telefono || '+51 900 000 000',
    departamentoId: fsProfile?.departamentoId || matchedDemo?.departamentoId || 2,
    departamentoCodigo:
      fsProfile?.departamentoCodigo || matchedDemo?.departamentoCodigo || 'TI_DESARROLLO',
    departamentoNombre:
      fsProfile?.departamentoNombre || matchedDemo?.departamentoNombre || 'TI & Desarrollo',
    departamento:
      fsProfile?.departamentoCodigo || matchedDemo?.departamento || 'TI_DESARROLLO',
    rolId: fsProfile?.rolId || matchedDemo?.rolId || 3,
    rolCodigo: fsProfile?.rolCodigo || matchedDemo?.rolCodigo || 'DEV_INGENIERO',
    rolNombre: fsProfile?.rolNombre || matchedDemo?.rolNombre || 'Ingeniero de Software / TI',
    rol: fsProfile?.rolCodigo || matchedDemo?.rol || 'DEV_INGENIERO',
    authProvider: 'firebase',
    isActive: true,
    ultimoLogin: new Date().toISOString(),
    permisos:
      fsProfile?.permisos ||
      matchedDemo?.permisos || ['TICKET_CREATE', 'TICKET_UPDATE', 'TICKET_ESCALATE'],
  };
}

export const firebaseAuthService = {
  /**
   * Inicio de sesión con Firebase Authentication (reemplaza Cognito)
   */
  async login(credentials: LoginCredentials): Promise<AuthResponse> {
    if (!isFirebaseConfigured()) {
      // Fallback local cuando aún no se han colocado las variables .env de Firebase
      const normEmail = credentials.email.trim().toLowerCase();
      const matched = Object.values(DEMO_USERS).find(
        (u) => u.email.toLowerCase() === normEmail
      );

      const user: User = matched
        ? {
            ...matched,
            firebaseUid: `local-fb-${matched.id}`,
            authProvider: 'offline_cache',
            ultimoLogin: new Date().toISOString(),
          }
        : {
            id: `local-${Date.now()}`,
            firebaseUid: `local-fb-${Date.now()}`,
            email: credentials.email.trim(),
            nombre: credentials.email.split('@')[0],
            apellido: 'OpsHub',
            departamentoId: 2,
            departamentoCodigo: 'TI_DESARROLLO',
            departamentoNombre: 'TI & Desarrollo',
            departamento: 'TI_DESARROLLO',
            rolCodigo: 'DEV_INGENIERO',
            rolNombre: 'Ingeniero de Software / TI',
            rol: 'DEV_INGENIERO',
            authProvider: 'offline_cache',
            isActive: true,
            ultimoLogin: new Date().toISOString(),
            permisos: ['TICKET_CREATE', 'TICKET_UPDATE', 'TICKET_ESCALATE'],
          };

      return {
        user,
        token: `firebase_demo_token_${Date.now()}`,
      };
    }

    try {
      const credential = await signInWithEmailAndPassword(
        auth,
        credentials.email.trim(),
        credentials.password
      );
      const token = await credential.user.getIdToken();
      const user = await buildAppUserFromFirebase(credential.user);

      // Registrar/actualizar último login en Firestore (`usuarios/{uid}`)
      await firestoreService.saveUserProfile(credential.user.uid, user);

      return { user, token };
    } catch (error: any) {
      throw new Error(mapFirebaseAuthError(error));
    }
  },

  /**
   * Registro de usuario nuevo en Firebase Authentication + perfil en Cloud Firestore
   */
  async register(data: RegisterData): Promise<AuthResponse> {
    const deptInfo = DEPT_MAP[data.departamentoId || 2] || DEPT_MAP[2];
    const fullName = `${data.nombre.trim()} ${(data.apellido || '').trim()}`.trim();

    if (!isFirebaseConfigured()) {
      const user: User = {
        id: `local-${Date.now()}`,
        firebaseUid: `local-fb-${Date.now()}`,
        email: data.email.trim(),
        nombre: data.nombre.trim(),
        apellido: data.apellido?.trim() || '',
        telefono: data.telefono || '+51 900 000 000',
        departamentoId: data.departamentoId || 2,
        departamentoCodigo: deptInfo.codigo,
        departamentoNombre: deptInfo.nombre,
        departamento: deptInfo.codigo,
        rolCodigo: 'AGENTE_SOPORTE',
        rolNombre: 'Agente de Operaciones',
        rol: 'AGENTE_SOPORTE',
        authProvider: 'offline_cache',
        isActive: true,
        ultimoLogin: new Date().toISOString(),
        permisos: ['TICKET_CREATE', 'TICKET_UPDATE'],
      };
      return {
        user,
        token: `firebase_demo_reg_${Date.now()}`,
      };
    }

    try {
      const credential = await createUserWithEmailAndPassword(
        auth,
        data.email.trim(),
        data.password
      );

      await updateProfile(credential.user, { displayName: fullName });
      const token = await credential.user.getIdToken();

      const newUser: User = {
        id: credential.user.uid,
        firebaseUid: credential.user.uid,
        email: data.email.trim(),
        nombre: data.nombre.trim(),
        apellido: data.apellido?.trim() || '',
        telefono: data.telefono || '+51 900 000 000',
        departamentoId: data.departamentoId || 2,
        departamentoCodigo: deptInfo.codigo,
        departamentoNombre: deptInfo.nombre,
        departamento: deptInfo.codigo,
        rolCodigo: 'AGENTE_SOPORTE',
        rolNombre: 'Especialista de Operaciones',
        rol: 'AGENTE_SOPORTE',
        authProvider: 'firebase',
        isActive: true,
        ultimoLogin: new Date().toISOString(),
        permisos: ['TICKET_CREATE', 'TICKET_UPDATE', 'TICKET_ESCALATE'],
      };

      // Persistir perfil completo en Cloud Firestore (`usuarios/{uid}`)
      await firestoreService.saveUserProfile(credential.user.uid, newUser);

      return { user: newUser, token };
    } catch (error: any) {
      throw new Error(mapFirebaseAuthError(error));
    }
  },

  /**
   * Cierre de sesión en Firebase Authentication
   */
  async logout(): Promise<void> {
    if (isFirebaseConfigured()) {
      try {
        await signOut(auth);
      } catch (err) {
        console.warn('[FirebaseAuth] Error al cerrar sesión:', err);
      }
    }
  },
};
