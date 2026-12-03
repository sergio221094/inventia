import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from '../schema';

/**
 * Alcance de una transacción para la seguridad por fila (RLS):
 * un comercio concreto o el administrador global.
 */
export type DbContext = { tenantId: string } | { platformAdmin: true };

export type Db = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

export function createDatabase(connectionString: string) {
  const pool = new Pool({ connectionString });
  const db: Db = drizzle(pool, { schema });

  return {
    db,
    /** Ejecuta `work` en una transacción limitada al contexto indicado. */
    withContext<T>(context: DbContext, work: (tx: Tx) => Promise<T>) {
      return db.transaction(async (tx) => {
        if ('platformAdmin' in context) {
          await tx.execute(
            sql`SELECT set_config('app.platform_admin', 'on', true)`,
          );
        } else {
          await tx.execute(
            sql`SELECT set_config('app.tenant_id', ${context.tenantId}, true)`,
          );
        }
        return work(tx);
      });
    },
    close: () => pool.end(),
  };
}

export type Database = ReturnType<typeof createDatabase>;
