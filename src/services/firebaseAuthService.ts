import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  updateProfile,
  User as FirebaseUser,
} from 'firebase/auth';
import { auth, isFirebaseConfigured } from '../config/firebase';
import { firestoreService } from './firestoreService';
import { AuthResponse, LoginCredentials, RegisterData, User } from '../types/auth';

const DEPT_MAP: Record<number, { codigo: string; nombre: string }> = {
  1: { codigo: 'SOP', nombre: 'Soporte Técnico' },
  2: { codigo: 'TI', nombre: 'TI & Desarrollo' },
  3: { codigo: 'VENTAS', nombre: 'Ventas Corporativas' },
  4: { codigo: 'MKT', nombre: 'Marketing & Producto' },
  5: { codigo: 'OPS', nombre: 'Operaciones & SRE' },
  6: { codigo: 'SEC_AUDIT', nombre: 'Seguridad y Auditoria' },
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
 * Construye el objeto User de PlatformOps a partir del usuario real de Firebase Auth + perfil en Firestore
 */
export async function buildAppUserFromFirebase(
  fbUser: FirebaseUser
): Promise<{ user: User; existsInFirestore: boolean }> {
  const email = fbUser.email || '';

  // Leer perfil real guardado en Cloud Firestore (`usuarios/{uid}`)
  const fsProfile = await firestoreService.getUserProfile(fbUser.uid);

  const displayNameParts = (fbUser.displayName || '').trim().split(/\s+/).filter(Boolean);
  const fallbackNombre = displayNameParts[0] || email.split('@')[0] || 'Usuario';
  const fallbackApellido = displayNameParts.slice(1).join(' ');

  const deptId = fsProfile?.departamentoId;
  const fallbackDept = deptId && DEPT_MAP[deptId] ? DEPT_MAP[deptId] : undefined;

  const user: User = {
    id: fbUser.uid,
    firebaseUid: fbUser.uid,
    email,
    nombre: fsProfile?.nombre || fallbackNombre,
    apellido: fsProfile?.apellido !== undefined ? fsProfile.apellido : fallbackApellido,
    telefono: fsProfile?.telefono ?? '',
    departamentoId: deptId,
    departamentoCodigo: fsProfile?.departamentoCodigo || fallbackDept?.codigo || '',
    departamentoNombre: fsProfile?.departamentoNombre || fallbackDept?.nombre || 'Operaciones',
    departamento: fsProfile?.departamentoCodigo || fallbackDept?.codigo || 'OPS',
    rolCodigo: fsProfile?.rolCodigo || 'AGENTE_SOPORTE',
    rolNombre: fsProfile?.rolNombre || 'Especialista de Operaciones',
    rol: fsProfile?.rolCodigo || 'AGENTE_SOPORTE',
    authProvider: 'firebase',
    isActive: true,
    ultimoLogin: new Date().toISOString(),
    permisos: fsProfile?.permisos || ['TICKET_CREATE', 'TICKET_UPDATE', 'TICKET_ESCALATE'],
  };

  return { user, existsInFirestore: Boolean(fsProfile) };
}

export const firebaseAuthService = {
  /**
   * Inicio de sesión con Firebase Authentication
   */
  async login(credentials: LoginCredentials): Promise<AuthResponse> {
    if (!isFirebaseConfigured()) {
      throw new Error('Firebase no está configurado. Verifica las variables de entorno .env.');
    }

    try {
      const credential = await signInWithEmailAndPassword(
        auth,
        credentials.email.trim(),
        credentials.password
      );
      const token = await credential.user.getIdToken();
      const { user, existsInFirestore } = await buildAppUserFromFirebase(credential.user);

      // Si el perfil ya existe en Firestore, solo actualizar ultimoLogin sin sobreescribir teléfono/departamento
      if (existsInFirestore) {
        await firestoreService.updateUserLastLogin(credential.user.uid);
      } else {
        await firestoreService.saveUserProfile(credential.user.uid, user);
      }

      return { user, token };
    } catch (error: any) {
      throw new Error(mapFirebaseAuthError(error));
    }
  },

  /**
   * Registro de usuario nuevo en Firebase Authentication + perfil real en Cloud Firestore
   */
  async register(data: RegisterData): Promise<AuthResponse> {
    if (!isFirebaseConfigured()) {
      throw new Error('Firebase no está configurado. Verifica las variables de entorno .env.');
    }

    const fallbackDept = (data.departamentoId && DEPT_MAP[data.departamentoId]) || DEPT_MAP[1];
    const deptCodigo = data.departamentoCodigo || fallbackDept.codigo;
    const deptNombre = data.departamentoNombre || fallbackDept.nombre;
    const fullName = `${data.nombre.trim()} ${(data.apellido || '').trim()}`.trim();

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
        apellido: (data.apellido || '').trim(),
        telefono: (data.telefono || '').trim(),
        departamentoId: data.departamentoId || 1,
        departamentoCodigo: deptCodigo,
        departamentoNombre: deptNombre,
        departamento: deptCodigo,
        rolCodigo: 'AGENTE_SOPORTE',
        rolNombre: 'Especialista de Operaciones',
        rol: 'AGENTE_SOPORTE',
        authProvider: 'firebase',
        isActive: true,
        ultimoLogin: new Date().toISOString(),
        permisos: ['TICKET_CREATE', 'TICKET_UPDATE', 'TICKET_ESCALATE'],
      };

      // Guardar el perfil REAL completo en Cloud Firestore (`usuarios/{uid}`)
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
