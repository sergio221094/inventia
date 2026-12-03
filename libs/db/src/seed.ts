/**
 * Crea el primer administrador global. Es la única vía (además de la base de
 * datos) para crear un platform_admin: la API lo rechaza.
 */
import 'dotenv/config';
import { hash } from '@node-rs/argon2';
import { eq } from 'drizzle-orm';
import { createDatabase } from './lib/database';
import { users } from './schema';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Falta la variable de entorno ${name}`);
  return value;
}

async function seed() {
  const username = required('SEED_ADMIN_USERNAME').trim().toLowerCase();
  const password = required('SEED_ADMIN_PASSWORD');
  if (password.length < 8) {
    throw new Error('SEED_ADMIN_PASSWORD debe tener al menos 8 caracteres');
  }
  const fullName =
    process.env['SEED_ADMIN_FULL_NAME'] || 'Administrador global';

  const database = createDatabase(required('DATABASE_URL_OWNER'));
  try {
    const [existing] = await database.db
      .select({ username: users.username })
      .from(users)
      .where(eq(users.role, 'platform_admin'))
      .limit(1);
    if (existing) {
      console.log(
        `Ya existe un administrador global (${existing.username}); no se creó otro.`,
      );
      return;
    }
    await database.db.insert(users).values({
      username,
      fullName,
      passwordHash: await hash(password),
      role: 'platform_admin',
    });
    console.log(`Administrador global "${username}" creado.`);
  } finally {
    await database.close();
  }
}

seed().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
