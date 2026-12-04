import { sessionSettings, users, type Tx } from '@org/db';
import { eq, isNull } from 'drizzle-orm';

const DEFAULTS = { idleLogout: true, idleMinutes: 3 };

/** Configuración vigente para un comercio; sin comercio, la global. */
export async function findSessionSettings(tx: Tx, tenantId: string | null) {
  const [row] = await tx
    .select({
      idleLogout: sessionSettings.idleLogout,
      idleMinutes: sessionSettings.idleMinutes,
    })
    .from(sessionSettings)
    .where(
      tenantId
        ? eq(sessionSettings.tenantId, tenantId)
        : isNull(sessionSettings.tenantId),
    );
  return row ?? { ...DEFAULTS };
}

/** La personalizada del usuario prevalece sobre la general. */
export function resolveSessionSettings(
  user: { idleLogout: boolean | null; idleMinutes: number | null },
  general: { idleLogout: boolean; idleMinutes: number },
) {
  const { idleLogout, idleMinutes } = user;
  return idleLogout === null || idleMinutes === null
    ? general
    : { idleLogout, idleMinutes };
}

/** Configuración que se aplica a un usuario. */
export async function findUserSessionSettings(
  tx: Tx,
  userId: string,
  tenantId: string | null,
) {
  const [user] = await tx
    .select({ idleLogout: users.idleLogout, idleMinutes: users.idleMinutes })
    .from(users)
    .where(eq(users.id, userId));
  return resolveSessionSettings(user, await findSessionSettings(tx, tenantId));
}
