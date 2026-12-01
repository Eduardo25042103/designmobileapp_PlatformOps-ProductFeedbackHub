# 📡 PlatformOps Hub Mobile — Arquitectura Híbrida (Firebase + SQLite + REST AWS)

Aplicación móvil en **React Native (Expo SDK 58)** basada en **PlatformOps Hub (*TuNegocio.pe*)**, adaptada con **Firebase Authentication**, persistencia local **Offline-First con SQLite (`expo-sqlite`)**, sincronización en la nube con **Cloud Firestore** (incluyendo almacenamiento de evidencias fotográficas optimizadas en **Base64 comprimido**), y consumo en paralelo del **Backend REST en AWS Lambda / API Gateway**.

---

## 🏛️ 1. Arquitectura Híbrida Implementada

```mermaid
flowchart TD
    subgraph MobileApp ["📱 App Móvil (React Native + Expo SDK 58)"]
        UI["🎨 Pantallas Obsidian Telemetry\n• Login / Registro (Firebase Auth)\n• Home KPIs & Telemetría\n• Bandeja de Incidencias + Filtros\n• Reportar Ticket + Cámara/Galería\n• Detalle 360° (Conflicto 409)\n• Clientes, Feedback, Avisos y Perfil"]

        ImgProc["🖼️ imageUtils (expo-image-manipulator)\nRedimensiona (≤720px) y comprime\na Base64 JPEG liviano (~40–150 KB)"]

        NetCtx["📡 NetworkContext (@react-native-community/netinfo)\nMonitoreo Online / Offline + Auto-Sync"]

        SQLite[("💾 SQLite Local (opshub_local.db)\n• tickets_local (Offline-First)\n• clients_cache\n• sync_logs")]

        Sync["⚡ SyncService (Motor Híbrido)\nSincroniza sin duplicados usando localUuid"]
    end

    subgraph Firebase ["🔥 Google Firebase Cloud (Plan Spark Gratuito)"]
        FBAuth["🔑 Firebase Authentication\nLogin, Registro y Sesión Persistente"]
        FS_Users[("👤 Firestore: usuarios/{uid}\nPerfiles, Roles y Departamentos")]
        FS_Tickets[("📄 Firestore: tickets_sync/{uuid}\nData clave sincronizada sin duplicados")]
        FS_Images[("🖼️ Firestore: evidencias_imagenes/{id}\nImágenes Base64 redimensionadas")]
    end

    subgraph AWS ["☁️ Servicios REST Externos (AWS API Gateway + Lambda)"]
        REST["🌐 API REST HTTPS (/api/v1)\n• GET /catalogs/departamentos\n• GET /clients  •  GET /announcements"]
    end

    UI --> FBAuth
    FBAuth --> FS_Users
    UI --> ImgProc
    ImgProc --> SQLite
    UI --> SQLite
    NetCtx --> Sync
    SQLite <--> Sync
    Sync <--> FS_Tickets
    Sync --> FS_Images
    UI <--> REST
```

---

## ✅ 2. Funcionalidades Clave

- **Autenticación con Firebase (`Firebase Authentication`):** Reemplaza el flujo anterior de Cognito por `signInWithEmailAndPassword`, `createUserWithEmailAndPassword`, `onAuthStateChanged` con persistencia nativa en `AsyncStorage` y almacenamiento del perfil real en Firestore (`usuarios/{uid}`).
- **Persistencia Local con SQLite (`expo-sqlite`):** Todos los tickets (creados y editados offline) y el caché de clientes SaaS se guardan en `opshub_local.db`. La app funciona sin conexión a internet y recupera la información al reiniciarse.
- **Sincronización con Cloud Firestore (sin duplicados):** Cada ticket se identifica por un `localUuid` determinístico usado como Document ID en `tickets_sync/{localUuid}` (`setDoc(..., { merge: true })`). Al detectarse retorno de internet (`NetInfo`), se sincronizan automáticamente los registros pendientes.
- **Imágenes en Firebase mediante Base64 Redimensionado (`expo-image-manipulator`):** Las fotos tomadas con cámara o elegidas de galería se redimensionan automáticamente (ancho máx. 720px, JPEG 45%, con recompresión adaptativa si supera ~280 KB) para guardarlas de forma liviana en SQLite y en la colección `evidencias_imagenes` de Firestore (compatible 100% con el plan gratuito **Spark** de Firebase).
- **Consumo de Servicios REST (AWS API Gateway / Lambda):** Consume en vivo el catálogo de departamentos (`/catalogs/departamentos`), el directorio de clientes SaaS (`/clients`, con caché offline SQLite) y los comunicados del sistema (`/announcements`).

---

## ⚙️ 3. Configuración del Entorno y Variables de Firebase

### Requisitos
- **Node.js** 18+ / 20+ LTS
- **npm** 9+
- **Expo Go** en dispositivo físico o **Android Studio Emulator**

### Configurar Firebase (`.env`)
1. Copia la plantilla de variables de entorno:
   ```bash
   cp .env.example .env
   ```
2. Completa los datos de tu proyecto desde **Firebase Console → Configuración del proyecto → Tus apps (Web SDK)**:
   ```ini
   EXPO_PUBLIC_FIREBASE_API_KEY=AIzaSy...
   EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN=tu-proyecto.firebaseapp.com
   EXPO_PUBLIC_FIREBASE_PROJECT_ID=tu-proyecto-id
   EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET=tu-proyecto.firebasestorage.app
   EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=123456789012
   EXPO_PUBLIC_FIREBASE_APP_ID=1:123456789012:web:abcdef123456
   ```
3. En Firebase Console habilita:
   - **Authentication → Sign-in method → Correo electrónico/contraseña**
   - **Firestore Database → Crear base de datos** (en modo prueba o con reglas para usuarios autenticados)

### Reglas Recomendadas de Firestore
```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /usuarios/{uid} {
      allow read, write: if request.auth != null && request.auth.uid == uid;
    }
    match /tickets_sync/{ticketId} {
      allow read, write: if request.auth != null;
    }
    match /evidencias_imagenes/{imageId} {
      allow read, write: if request.auth != null;
    }
  }
}
```

---

## 🚀 4. Ejecución en Desarrollo

```bash
# 1. Instalar dependencias
npm install

# 2. Iniciar Expo
npx expo start

# Opciones en consola:
#  - Presiona 'a' para Emulador Android
#  - Escanea el QR con Expo Go en tu teléfono
```

---

## 📦 5. Generar APK Instalable (Android)

El perfil `preview` en [`eas.json`](./eas.json) ya está configurado para emitir un `.apk` directo:

```bash
# 1. Iniciar sesión en Expo EAS
npx eas login

# 2. Compilar APK instalable para Android
npx eas build -p android --profile preview
```

Al terminar la compilación, EAS generará un enlace directo y código QR para descargar e instalar el `.apk` en cualquier dispositivo Android físico.

---

## 👥 6. Equipo de Desarrollo y Datos Académicos

- **Institución:** Instituto de Educación Superior IDAT — Escuela de Tecnología
- **Unidad Didáctica:** Desarrollo de Aplicaciones Móviles 1 (Evaluación Final)
- **Docente:** Hinostroza Macavilca, Albin Anthony
- **Integrantes:**
  - Cahuana Ccallocunto, Aldair Santos (`SL70869993`)
  - Monroy Gutierrez, Henry Raul (`SV45340722`)
  - Morales Quiroga, Josue David (`VV60962824`)
  - Sánchez Peña, Eduardo Enrique (`IV73197168`)
