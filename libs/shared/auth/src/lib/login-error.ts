import { HttpErrorResponse } from '@angular/common/http';

export interface LoginError {
  /** "warning": no es un dato mal escrito, reintentar de inmediato no sirve. */
  kind: 'error' | 'warning';
  message: string;
}

export function toLoginError({ status, error }: HttpErrorResponse): LoginError {
  const detail: unknown = error?.message;
  const message = Array.isArray(detail) ? detail.join(' ') : detail;

  if ([400, 401, 403, 410].includes(status) && typeof message === 'string') {
    const blocked =
      status === 403 || status === 410 || message.includes('bloqueado');
    return { kind: blocked ? 'warning' : 'error', message };
  }
  return {
    kind: 'warning',
    message:
      'No pudimos conectar con el servidor. Revisa tu conexión e intenta de nuevo.',
  };
}
