import { Capacitor } from '@capacitor/core';
import { environment } from '../environments/environment';

/** En el navegador se usa el proxy de desarrollo; en el teléfono, la URL completa. */
export function apiUrl(): string {
  const url = Capacitor.isNativePlatform()
    ? environment.nativeApiUrl(Capacitor.getPlatform())
    : '';
  return url || '/api';
}
