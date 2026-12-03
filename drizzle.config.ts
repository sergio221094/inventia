import 'dotenv/config';
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './libs/db/src/schema.ts',
  out: './libs/db/migrations',
  dbCredentials: {
    // Las migraciones siempre con el usuario dueño de las tablas.
    url: process.env.DATABASE_URL_OWNER!,
  },
  strict: true,
  verbose: true,
});
