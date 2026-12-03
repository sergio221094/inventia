export const environment = {
  /**
   * URL completa de la API publicada (https://…/api), usada en el teléfono.
   * Falta definirla antes de distribuir la app.
   */
  nativeApiUrl: (platform: string): string => {
    void platform;
    return '';
  },
};
