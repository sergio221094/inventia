import { HttpErrorResponse } from '@angular/common/http';

/** La API ya explica en español los datos rechazados. */
export function apiErrorMessage(
  { status, error }: HttpErrorResponse,
  fallback: string,
): string {
  const detail: unknown = error?.message;
  if ([400, 403, 404, 409].includes(status) && detail) {
    return Array.isArray(detail) ? detail.join(' ') : String(detail);
  }
  return fallback;
}
