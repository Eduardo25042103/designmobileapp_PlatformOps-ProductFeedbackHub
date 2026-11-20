import * as ImageManipulator from 'expo-image-manipulator';

export interface CompressedImageResult {
  base64DataUri: string;
  rawBase64: string;
  fileName: string;
  mimeType: string;
  tamanoBytes: number;
  width: number;
  height: number;
}

// Límite objetivo en bytes (~280 KB) para mantener los documentos de Firestore rápidos y livianos
// (Firestore permite hasta 1 MiB por documento, ideal en plan gratuito Spark sin pagar Storage)
const TARGET_MAX_BYTES = 280 * 1024;

/**
 * Estima el tamaño real en bytes de una cadena Base64
 */
function estimateBase64Bytes(base64: string): number {
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.floor((base64.length * 3) / 4) - padding;
}

/**
 * Redimensiona y comprime una imagen seleccionada desde cámara o galería
 * y retorna una cadena Base64 liviana lista para guardarse en SQLite y Cloud Firestore.
 */
export async function compressImageToBase64(
  uri: string,
  originalFileName?: string | null
): Promise<CompressedImageResult> {
  // Paso 1: Redimensionar a ancho máximo de 720px y comprimir JPEG al 45%
  let result = await ImageManipulator.manipulateAsync(
    uri,
    [{ resize: { width: 720 } }],
    {
      compress: 0.45,
      format: ImageManipulator.SaveFormat.JPEG,
      base64: true,
    }
  );

  let rawBase64 = result.base64 || '';
  let sizeBytes = estimateBase64Bytes(rawBase64);

  // Paso 2: Si aún supera el límite objetivo, comprimir más agresivamente (ancho 520px, calidad 30%)
  if (sizeBytes > TARGET_MAX_BYTES) {
    result = await ImageManipulator.manipulateAsync(
      result.uri,
      [{ resize: { width: 520 } }],
      {
        compress: 0.3,
        format: ImageManipulator.SaveFormat.JPEG,
        base64: true,
      }
    );
    rawBase64 = result.base64 || '';
    sizeBytes = estimateBase64Bytes(rawBase64);
  }

  // Paso 3: Red de seguridad extrema (< 450 KB garantizado para Firestore)
  if (sizeBytes > 450 * 1024) {
    result = await ImageManipulator.manipulateAsync(
      result.uri,
      [{ resize: { width: 400 } }],
      {
        compress: 0.22,
        format: ImageManipulator.SaveFormat.JPEG,
        base64: true,
      }
    );
    rawBase64 = result.base64 || '';
    sizeBytes = estimateBase64Bytes(rawBase64);
  }

  const safeName = (originalFileName || `evidencia_${Date.now()}.jpg`).replace(
    /\.[^/.]+$/,
    '.jpg'
  );

  return {
    base64DataUri: `data:image/jpeg;base64,${rawBase64}`,
    rawBase64,
    fileName: safeName,
    mimeType: 'image/jpeg',
    tamanoBytes: sizeBytes,
    width: result.width,
    height: result.height,
  };
}
