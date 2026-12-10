/**
 * Preparación de la imagen del producto en el navegador: se recorta cuadrada,
 * se reduce a dos tamaños fijos y se comprime antes de subirla. Así la API
 * recibe archivos pequeños y uniformes, y no necesita procesar imágenes.
 *
 * Los tamaños y pesos coinciden con los que la API exige (product-image.ts).
 */

/** Lado en píxeles de cada versión. */
export const IMAGE_SIDE = { full: 512, thumb: 128 } as const;

/** Peso al que se apunta; la API acepta hasta 120 KB y 24 KB. */
const TARGET_BYTES = { full: 80 * 1024, thumb: 12 * 1024 } as const;
const MAX_BYTES = { full: 120 * 1024, thumb: 24 * 1024 } as const;

/** Calidades que se prueban, de mejor a peor, hasta entrar en el peso. */
const QUALITIES = [0.86, 0.8, 0.72, 0.64, 0.55, 0.45, 0.35];

/** Archivo de entrada: más grande no aporta nada a 512 px y tarda en leerse. */
export const MAX_INPUT_BYTES = 15 * 1024 * 1024;
/** Lado mínimo del recorte; con menos la imagen se vería borrosa. */
export const MIN_SOURCE_SIDE = 200;

export const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/** Cuadro a recortar, en píxeles de la imagen original. */
export interface SquareCrop {
  x: number;
  y: number;
  size: number;
}

export interface PreparedImage {
  full: Blob;
  thumb: Blob;
  /** Para la vista previa antes de guardar; liberar con URL.revokeObjectURL. */
  previewUrl: string;
}

export class ImageFileError extends Error {}

/** Lee el archivo respetando la orientación de la cámara (EXIF). */
export async function loadImage(file: File): Promise<ImageBitmap> {
  if (!ACCEPTED_TYPES.includes(file.type)) {
    throw new ImageFileError('Usa una imagen JPG, PNG o WebP.');
  }
  if (file.size > MAX_INPUT_BYTES) {
    throw new ImageFileError('La imagen pesa más de 15 MB. Elige otra.');
  }
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new ImageFileError('No pudimos leer la imagen. Prueba con otra.');
  }
  if (Math.min(bitmap.width, bitmap.height) < MIN_SOURCE_SIDE) {
    bitmap.close();
    throw new ImageFileError(
      `La imagen es muy pequeña: debe medir al menos ${MIN_SOURCE_SIDE}×${MIN_SOURCE_SIDE} px.`,
    );
  }
  return bitmap;
}

/** Ya es cuadrada (o casi: hasta 1 % de diferencia no amerita recortar). */
export function isSquare(width: number, height: number): boolean {
  return Math.abs(width - height) <= Math.max(width, height) * 0.01;
}

/** Cuadro centrado más grande posible. */
export function centeredCrop(width: number, height: number): SquareCrop {
  const size = Math.min(width, height);
  return {
    x: Math.round((width - size) / 2),
    y: Math.round((height - size) / 2),
    size,
  };
}

/** Recorta, reduce a 512 y 128 px y comprime ambas versiones. */
export async function prepareImage(
  source: CanvasImageSource,
  crop: SquareCrop,
): Promise<PreparedImage> {
  const full = drawSquare(source, crop, IMAGE_SIDE.full);
  const thumb = drawSquare(
    full,
    { x: 0, y: 0, size: IMAGE_SIDE.full },
    IMAGE_SIDE.thumb,
  );
  const [fullBlob, thumbBlob] = await Promise.all([
    compress(full, 'full'),
    compress(thumb, 'thumb'),
  ]);
  return {
    full: fullBlob,
    thumb: thumbBlob,
    previewUrl: URL.createObjectURL(fullBlob),
  };
}

/**
 * Dibuja el recorte en un lienzo cuadrado de `side` px. Al reducir mucho se
 * hace por mitades: de un solo paso, los navegadores dejan bordes dentados.
 * Fondo blanco: las transparencias de un PNG no quedan negras en JPEG.
 */
function drawSquare(
  source: CanvasImageSource,
  crop: SquareCrop,
  side: number,
): HTMLCanvasElement {
  let current: CanvasImageSource = source;
  let region = crop;
  while (region.size / 2 >= side * 1.5) {
    const half = Math.round(region.size / 2);
    const step = canvas(half);
    paint(step, current, region, half);
    current = step;
    region = { x: 0, y: 0, size: half };
  }
  const result = canvas(side);
  paint(result, current, region, side);
  return result;
}

function paint(
  target: HTMLCanvasElement,
  source: CanvasImageSource,
  crop: SquareCrop,
  side: number,
): void {
  const context = target.getContext('2d');
  if (!context) throw new ImageFileError('Tu navegador no puede procesar imágenes.');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, side, side);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, crop.x, crop.y, crop.size, crop.size, 0, 0, side, side);
}

function canvas(side: number): HTMLCanvasElement {
  const element = document.createElement('canvas');
  element.width = side;
  element.height = side;
  return element;
}

/**
 * WebP con la mejor calidad que entre en el peso objetivo. Si el navegador no
 * codifica WebP (Safari antiguo devuelve PNG), se usa JPEG.
 */
async function compress(
  source: HTMLCanvasElement,
  variant: keyof typeof IMAGE_SIDE,
): Promise<Blob> {
  let type = 'image/webp';
  let smallest: Blob | null = null;
  for (const quality of QUALITIES) {
    let blob = await toBlob(source, type, quality);
    if (blob.type !== type) {
      type = 'image/jpeg';
      blob = await toBlob(source, type, quality);
    }
    if (!smallest || blob.size < smallest.size) smallest = blob;
    if (blob.size <= TARGET_BYTES[variant]) return blob;
  }
  if (smallest && smallest.size <= MAX_BYTES[variant]) return smallest;
  throw new ImageFileError(
    'La imagen tiene demasiado detalle para comprimirla. Prueba con otra.',
  );
}

function toBlob(
  source: HTMLCanvasElement,
  type: string,
  quality: number,
): Promise<Blob> {
  return new Promise((resolve, reject) =>
    source.toBlob(
      (blob) =>
        blob
          ? resolve(blob)
          : reject(new ImageFileError('No pudimos comprimir la imagen.')),
      type,
      quality,
    ),
  );
}
