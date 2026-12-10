import { Injectable, NotFoundException } from '@nestjs/common';
import {
  sessionSettings,
  tenants,
  users,
  type Database,
  type Tx,
} from '@org/db';
import { and, asc, eq, ne } from 'drizzle-orm';
import { dbContext, type Actor } from '../access/actor';
import { assertCanConfigureUser } from '../access/policy';
import { InjectDatabase } from '../database/database.module';
import type { SessionSettingsDto } from './session-settings.dto';
import {
  findSessionSettings,
  resolveSessionSettings,
} from './session-settings.query';

const columns = {
  id: users.id,
  username: users.username,
  fullName: users.fullName,
  phone: users.phone,
  role: users.role,
  tenantId: users.tenantId,
  tenantName: tenants.name,
  idleLogout: users.idleLogout,
  idleMinutes: users.idleMinutes,
};

function selectUsers(tx: Tx) {
  return tx
    .select(columns)
    .from(users)
    .leftJoin(tenants, eq(tenants.id, users.tenantId));
}

/**
 * Usuarios que `actor` puede configurar. El propio queda fuera: se cambia en la
 * configuración general. RLS limita además al comercio.
 */
const configurableBy = (actor: Actor) =>
  and(
    ne(users.id, actor.id),
    actor.role === 'platform_admin' ? undefined : eq(users.role, 'seller'),
  );

const personalValues = (settings: SessionSettingsDto | null) => ({
  idleLogout: settings?.idleLogout ?? null,
  idleMinutes: settings?.idleMinutes ?? null,
  updatedAt: new Date(),
});

type Row = Awaited<ReturnType<typeof selectUsers>>[number];

/** Con RLS, un usuario de otro comercio simplemente no existe. */
async function findTarget(tx: Tx, actor: Actor, id: string): Promise<Row> {
  const [user] = await selectUsers(tx).where(eq(users.id, id));
  if (!user) throw new NotFoundException('Usuario no encontrado.');
  assertCanConfigureUser(actor, user);
  return user;
}

/** Añade la configuración que se le aplica y si es personalizada. */
async function toView(tx: Tx, rows: Row[]) {
  const general = new Map<
    string | null,
    Awaited<ReturnType<typeof findSessionSettings>>
  >();
  for (const { tenantId } of rows) {
    if (!general.has(tenantId)) {
      general.set(tenantId, await findSessionSettings(tx, tenantId));
    }
  }
  return rows.map(({ tenantId, idleLogout, idleMinutes, ...user }) => ({
    ...user,
    personalized: idleLogout !== null,
    ...resolveSessionSettings(
      { idleLogout, idleMinutes },
      general.get(tenantId) as NonNullable<ReturnType<typeof general.get>>,
    ),
  }));
}

@Injectable()
export class SessionSettingsService {
  constructor(@InjectDatabase() private readonly database: Database) {}

  /** La general. El comercio sale del usuario autenticado. */
  get(actor: Actor) {
    return this.database.withContext(dbContext(actor), async (tx) => {
      const [own] = await selectUsers(tx).where(eq(users.id, actor.id));
      return {
        ...(await findSessionSettings(tx, actor.tenantId)),
        // Quien consulta tiene una propia que prevalece sobre esta.
        personalized: own.idleLogout !== null,
      };
    });
  }

  save(actor: Actor, { idleLogout, idleMinutes }: SessionSettingsDto) {
    const values = { idleLogout, idleMinutes };
    return this.database.withContext(dbContext(actor), async (tx) => {
      await tx
        .insert(sessionSettings)
        .values({ ...values, tenantId: actor.tenantId })
        .onConflictDoUpdate({
          target: sessionSettings.tenantId,
          set: { ...values, updatedAt: new Date() },
        });
      return values;
    });
  }

  /** Usuarios cuya configuración puede cambiar quien consulta. */
  listUsers(actor: Actor) {
    return this.database.withContext(dbContext(actor), async (tx) => {
      const rows = await selectUsers(tx)
        .where(configurableBy(actor))
        .orderBy(asc(users.fullName));
      return toView(tx, rows);
    });
  }

  getUser(actor: Actor, id: string) {
    return this.database.withContext(dbContext(actor), async (tx) => {
      const [view] = await toView(tx, [await findTarget(tx, actor, id)]);
      return view;
    });
  }

  /** Con null el usuario vuelve a la configuración general. */
  setUser(actor: Actor, id: string, settings: SessionSettingsDto | null) {
    return this.database.withContext(dbContext(actor), async (tx) => {
      await findTarget(tx, actor, id);
      await tx
        .update(users)
        .set(personalValues(settings))
        .where(eq(users.id, id));
      const [view] = await toView(tx, [await findTarget(tx, actor, id)]);
      return view;
    });
  }

  /** Aplica lo mismo a todos los usuarios que `actor` puede configurar. */
  setAllUsers(actor: Actor, settings: SessionSettingsDto | null) {
    return this.database.withContext(dbContext(actor), async (tx) => {
      await tx
        .update(users)
        .set(personalValues(settings))
        .where(configurableBy(actor));
      const rows = await selectUsers(tx)
        .where(configurableBy(actor))
        .orderBy(asc(users.fullName));
      return toView(tx, rows);
    });
  }
}
