import { Injectable, Logger } from '@nestjs/common';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';

/**
 * Archivos de la aplicación (por ahora, imágenes de productos). La base de
 * datos solo guarda la clave (`products/<comercio>/<producto>/<nombre>.webp`);
 * los bytes viven aquí.
 *
 * Hoy se guardan en una carpeta local (`MEDIA_DIR`, por defecto `uploads/`) y
 * la propia API los sirve en `/api/media/…`. En producción basta con otra
 * implementación de esta clase (S3, R2…) y con `MEDIA_BASE_URL` apuntando al
 * bucket o CDN: la API deja de servirlos y las URL salen de esa dirección.
 */
export abstract class MediaStorage {
  abstract put(key: string, data: Buffer, contentType: string): Promise<void>;
  abstract delete(key: string): Promise<void>;
}

/** Carpeta local: desarrollo y pruebas. */
@Injectable()
export class LocalMediaStorage extends MediaStorage {
  readonly root = localMediaDir();

  async put(key: string, data: Buffer): Promise<void> {
    const file = this.path(key);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, data);
  }

  async delete(key: string): Promise<void> {
    await rm(this.path(key), { force: true });
  }

  /** Ruta absoluta del archivo; nunca fuera de la carpeta. */
  private path(key: string): string {
    const file = resolve(this.root, key);
    if (!file.startsWith(this.root + sep)) {
      throw new Error(`Clave de archivo inválida: ${key}`);
    }
    return file;
  }
}

/** Carpeta de los archivos locales, relativa a donde se ejecuta la API. */
export function localMediaDir(): string {
  return resolve(process.env['MEDIA_DIR'] || 'uploads');
}

/**
 * Dirección pública de un archivo. Con `MEDIA_BASE_URL` (bucket o CDN) es
 * absoluta; sin ella, relativa a la API (`/media/…`) y el cliente le antepone
 * su URL base.
 */
export function mediaUrl(key: string): string {
  const base = process.env['MEDIA_BASE_URL']?.replace(/\/+$/, '');
  return `${base || '/media'}/${key}`;
}

/** La API sirve la carpeta local solo si no hay almacenamiento externo. */
export const servesLocalMedia = () => !process.env['MEDIA_BASE_URL'];

/** Borra sin romper el flujo: un archivo huérfano es preferible a un error. */
export async function deleteQuietly(
  storage: MediaStorage,
  keys: string[],
): Promise<void> {
  const results = await Promise.allSettled(keys.map((k) => storage.delete(k)));
  results.forEach((result, i) => {
    if (result.status === 'rejected') {
      Logger.warn(
        `No se pudo borrar ${keys[i]}: ${String(result.reason)}`,
        'MediaStorage',
      );
    }
  });
}
