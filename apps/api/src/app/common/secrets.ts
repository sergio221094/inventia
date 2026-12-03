import { createHash, randomBytes } from 'node:crypto';

/** Token aleatorio para dispositivos y sesiones. */
export const newToken = () => randomBytes(32).toString('base64url');

/** Los tokens tienen alta entropía, así que basta SHA-256 para guardarlos. */
export const hashToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');
