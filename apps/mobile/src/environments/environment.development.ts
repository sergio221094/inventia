export const environment = {
  /**
   * API local vista desde el simulador o emulador. En un teléfono real, cambia
   * por la IP de tu computador en la red, p. ej. http://192.168.1.20:3000/api
   */
  nativeApiUrl: (platform: string): string =>
    platform === 'android'
      ? 'http://10.0.2.2:3000/api'
      : 'http://localhost:3000/api',
};
