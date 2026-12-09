import { config } from 'dotenv';
import { resolve } from 'node:path';

// Las URLs de conexión viven en el .env de la raíz del monorepo.
config({ path: resolve(__dirname, '../../../.env'), quiet: true });
