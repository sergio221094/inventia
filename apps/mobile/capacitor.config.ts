import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'co.inventia.app',
  appName: 'InventiApp',
  webDir: '../../dist/apps/mobile/browser',
  plugins: {
    // En el teléfono las peticiones salen por la capa nativa, sin CORS.
    CapacitorHttp: { enabled: true },
  },
};

export default config;
