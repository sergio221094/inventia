import { randomBytes } from 'node:crypto';
import { mediaUrl } from '../../media/media-storage';

export type ProductImageVariant = 'full' | 'thumb';

/**
 * Imagen del producto: el cliente la entrega ya recortada y comprimida; aquí se
 * verifica el binario (no se confía en el nombre ni en el Content-Type) antes
 * de guardarlo en el almacenamiento de archivos.
 */

/** Lado exacto de cada variante, en píxeles. */
export const IMAGE_SIDE: Record<ProductImageVariant, number> = {
  full: 512,
  thumb: 128,
};

/** Peso máximo aceptado por variante (el cliente apunta a ~80 KB y ~12 KB). */
export const IMAGE_MAX_BYTES: Record<ProductImageVariant, number> = {
  full: 120 * 1024,
  thumb: 24 * 1024,
};

export interface ImageInfo {
  contentType: 'image/webp' | 'image/jpeg';
  width: number;
  height: number;
}

/**
 * Formato y dimensiones leyendo las cabeceras del archivo. Solo WebP (estático)
 * y JPEG; cualquier otra cosa → null.
 */
export function inspectImage(data: Buffer): ImageInfo | null {
  return inspectWebp(data) ?? inspectJpeg(data);
}

function inspectWebp(b: Buffer): ImageInfo | null {
  if (b.length < 30) return null;
  if (b.toString('ascii', 0, 4) !== 'RIFF') return null;
  if (b.toString('ascii', 8, 12) !== 'WEBP') return null;
  // El tamaño declarado debe caber en el archivo (archivo truncado o inflado).
  if (b.readUInt32LE(4) + 8 > b.length) return null;
  const chunk = b.toString('ascii', 12, 16);
  const webp = (width: number, height: number): ImageInfo => ({
    contentType: 'image/webp',
    width,
    height,
  });
  if (chunk === 'VP8 ') {
    // Fotograma con pérdida: código de inicio 9d 01 2a y 14 bits por lado.
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
    return webp(b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff);
  }
  if (chunk === 'VP8L') {
    // Sin pérdida: firma 0x2f y luego ancho-1 y alto-1 en 14 bits cada uno.
    if (b[20] !== 0x2f) return null;
    const bits = b.readUInt32LE(21);
    return webp((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
  }
  if (chunk === 'VP8X') {
    // Extendido: se rechaza el animado (bandera 0x02).
    if (b[20] & 0x02) return null;
    return webp(b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1);
  }
  return null;
}

/** Marcadores SOF que traen las dimensiones (excluye DHT, JPG y DAC). */
const JPEG_SOF = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

function inspectJpeg(b: Buffer): ImageInfo | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff) {
    return null;
  }
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    if (marker === 0xff) {
      i += 1; // relleno
      continue;
    }
    if (
      marker === 0xd8 ||
      (marker >= 0xd0 && marker <= 0xd7) ||
      marker === 0x01
    ) {
      i += 2; // marcadores sin longitud
      continue;
    }
    if (JPEG_SOF.has(marker)) {
      return {
        contentType: 'image/jpeg',
        height: b.readUInt16BE(i + 5),
        width: b.readUInt16BE(i + 7),
      };
    }
    if (marker === 0xd9 || marker === 0xda) return null; // fin o datos sin SOF
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}

/** Problema de una variante, o null si cumple formato, lado y peso. */
export function imageProblem(
  variant: ProductImageVariant,
  data: Buffer | undefined,
): string | null {
  const label = variant === 'full' ? 'La imagen' : 'La miniatura';
  if (!data?.length) return `${label} es obligatoria.`;
  if (data.length > IMAGE_MAX_BYTES[variant]) {
    return `${label} pesa más de ${IMAGE_MAX_BYTES[variant] / 1024} KB.`;
  }
  const info = inspectImage(data);
  if (!info) return `${label} debe ser WebP o JPEG.`;
  const side = IMAGE_SIDE[variant];
  if (info.width !== side || info.height !== side) {
    return `${label} debe medir ${side}×${side} px (llegó de ${info.width}×${info.height}).`;
  }
  return null;
}

// ---------- Archivos y URL ----------

const EXTENSION = { 'image/webp': 'webp', 'image/jpeg': 'jpg' } as const;

/**
 * Clave de la imagen grande: `products/<comercio>/<producto>/<nombre>.webp`.
 * El nombre es aleatorio (128 bits): no se adivina y cambia con cada carga,
 * así que la URL se puede guardar en caché sin caducidad.
 */
export function newImageKey(
  tenantId: string,
  productId: string,
  contentType: ImageInfo['contentType'],
): string {
  const name = randomBytes(16).toString('base64url');
  return `products/${tenantId}/${productId}/${name}.${EXTENSION[contentType]}`;
}

/** La miniatura va junto a la grande: `<nombre>-thumb.webp`. */
export function thumbKey(key: string): string {
  return key.replace(/\.(webp|jpg)$/, '-thumb.$1');
}

export interface ProductImageUrls {
  /** 512×512: detalle y vista ampliada. */
  url: string;
  /** 128×128: tarjetas. */
  thumbUrl: string;
}

export function imageUrls(product: {
  imagePath: string | null;
}): ProductImageUrls | null {
  const key = product.imagePath;
  if (!key) return null;
  return { url: mediaUrl(key), thumbUrl: mediaUrl(thumbKey(key)) };
}

/** El producto tal como sale de la API: con las URL de su imagen (o null). */
export function withImage<T extends { imagePath: string | null }>(
  product: T,
): T & { image: ProductImageUrls | null } {
  return { ...product, image: imageUrls(product) };
}
