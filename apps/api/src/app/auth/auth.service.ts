import {
  BadRequestException,
  ForbiddenException,
  GoneException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { hash, verify } from '@node-rs/argon2';
import {
  devices,
  pointsOfSale,
  refreshTokens,
  tenants,
  userDevicePins,
  userPointsOfSale,
  users,
  type Database,
  type Tx,
} from '@org/db';
import { and, asc, eq, gt, isNull, sql } from 'drizzle-orm';
import { dbContext, type Actor, type Role } from '../access/actor';
import { hashToken, newToken } from '../common/secrets';
import { InjectDatabase } from '../database/database.module';
import { findUserSessionSettings } from '../session-settings/session-settings.query';

export interface AccessPayload {
  sub: string;
  role: Role;
  tenantId: string | null;
  deviceId?: string;
}

const BAD_PASSWORD = 'Usuario o contraseña incorrectos.';
const BAD_PIN = 'Usuario o PIN incorrectos.';
const BAD_SESSION = 'La sesión no es válida o ya venció.';
const BAD_DEVICE = 'Dispositivo no autorizado o revocado.';
const PIN_GONE = 'El PIN ya no está disponible. Ingresa con tu contraseña.';
const LOCKED =
  'Usuario bloqueado temporalmente por intentos fallidos. Intenta en 15 minutos.';
const MAX_PIN_ATTEMPTS = 5;

type Attempt<T> =
  { ok: true; value: T } | { ok: false; error: UnauthorizedException };

@Injectable()
export class AuthService {
  // Se verifica contra este hash cuando el usuario no existe, para que la
  // respuesta tarde lo mismo y no revele qué usuarios hay.
  private readonly decoyHash = hash(newToken());

  constructor(
    @InjectDatabase() private readonly database: Database,
    private readonly jwt: JwtService,
  ) {}

  async login(username: string, password: string) {
    const { rows } = await this.database.db.execute<{
      id: string;
      tenant_id: string | null;
    }>(sql`SELECT id, tenant_id FROM auth_find_user(${username})`);
    const found = rows[0];
    if (!found) return this.rejectUnknown(password, BAD_PASSWORD);

    return this.attempt(
      { tenantId: found.tenant_id },
      eq(users.id, found.id),
      password,
      'passwordHash',
      BAD_PASSWORD,
    );
  }

  async loginWithPin(deviceToken: string, username: string, pin: string) {
    const { rows } = await this.database.db.execute<{
      id: string;
      tenant_id: string;
      revoked: boolean;
    }>(sql`SELECT * FROM auth_find_device(${hashToken(deviceToken)})`);
    const device = rows[0];
    if (!device || device.revoked) {
      throw new UnauthorizedException(BAD_DEVICE);
    }

    // El contexto es el comercio del dispositivo: un vendedor de otro comercio
    // no existe aquí.
    return this.attempt(
      { tenantId: device.tenant_id },
      and(eq(users.username, username), eq(users.role, 'seller')),
      pin,
      'pinHash',
      BAD_PIN,
      device.id,
    );
  }

  /** Activa un PIN en el teléfono de quien ya ingresó, confirmando su clave. */
  async createDevicePin(actor: Actor, password: string, pin: string) {
    const pinHash = await hash(pin);
    const deviceToken = newToken();
    const error = await this.database.withContext(
      dbContext(actor),
      async (tx) => {
        const [user] = await tx
          .select()
          .from(users)
          .where(eq(users.id, actor.id))
          .for('update');
        if (user.lockedUntil && user.lockedUntil > new Date()) return LOCKED;
        if (!(await verify(user.passwordHash, password))) {
          // No se lanza aquí: la transacción debe confirmar el contador.
          await tx.execute(sql`SELECT auth_register_failed_login(${user.id})`);
          return 'La contraseña no es correcta.';
        }
        await tx.insert(userDevicePins).values({
          tenantId: actor.tenantId,
          userId: actor.id,
          tokenHash: hashToken(deviceToken),
          pinHash,
        });
        return null;
      },
    );
    // 400 y no 401: la sesión sigue siendo válida.
    if (error) throw new BadRequestException(error);
    return { deviceToken };
  }

  async loginWithDevicePin(deviceToken: string, pin: string) {
    const found = await this.findDevicePin(deviceToken);
    if (!found) throw new GoneException(PIN_GONE);

    const result = await this.database.withContext(
      dbContext({ tenantId: found.tenant_id }),
      async (tx) => {
        // La fila queda bloqueada: los intentos en paralelo no esquivan el límite.
        const [device] = await tx
          .select()
          .from(userDevicePins)
          .where(eq(userDevicePins.id, found.id))
          .for('update');
        if (!device) return { error: new GoneException(PIN_GONE) };
        const same = eq(userDevicePins.id, device.id);

        if (!(await verify(device.pinHash, pin))) {
          const failedAttempts = device.failedAttempts + 1;
          const left = MAX_PIN_ATTEMPTS - failedAttempts;
          if (left <= 0) {
            await tx.delete(userDevicePins).where(same);
            return { error: new GoneException(PIN_GONE) };
          }
          await tx
            .update(userDevicePins)
            .set({ failedAttempts, updatedAt: new Date() })
            .where(same);
          return {
            error: new UnauthorizedException(
              `PIN incorrecto. Intentos restantes: ${left}.`,
            ),
          };
        }

        const user = await this.activeUser(tx, device.userId);
        await tx
          .update(userDevicePins)
          .set({ failedAttempts: 0, updatedAt: new Date() })
          .where(same);
        return { session: await this.openSession(tx, user) };
      },
    );
    if (result.error) throw result.error;
    return result.session;
  }

  async revokeDevicePin(deviceToken: string): Promise<void> {
    const found = await this.findDevicePin(deviceToken);
    if (!found) return;
    await this.database.withContext(
      dbContext({ tenantId: found.tenant_id }),
      (tx) => tx.delete(userDevicePins).where(eq(userDevicePins.id, found.id)),
    );
  }

  async refresh(token: string) {
    const session = await this.findSession(token);
    if (!session) throw new UnauthorizedException(BAD_SESSION);

    return this.database.withContext(
      dbContext({ tenantId: session.tenant_id }),
      async (tx) => {
        // Cada token de renovación sirve una sola vez.
        const used = await tx
          .update(refreshTokens)
          .set({ revokedAt: new Date() })
          .where(
            and(
              eq(refreshTokens.id, session.id),
              isNull(refreshTokens.revokedAt),
              gt(refreshTokens.expiresAt, new Date()),
            ),
          )
          .returning({ id: refreshTokens.id });
        if (!used.length) throw new UnauthorizedException(BAD_SESSION);

        const deviceId = session.device_id ?? undefined;
        const user = await this.activeUser(tx, session.user_id, deviceId);
        return this.openSession(tx, user, deviceId);
      },
    );
  }

  async logout(token: string): Promise<void> {
    const session = await this.findSession(token);
    if (!session) return;
    await this.database.withContext(
      dbContext({ tenantId: session.tenant_id }),
      (tx) =>
        tx
          .update(refreshTokens)
          .set({ revokedAt: new Date() })
          .where(eq(refreshTokens.id, session.id)),
    );
  }

  async resolveActor(payload: AccessPayload): Promise<Actor> {
    const user = await this.database.withContext(dbContext(payload), (tx) =>
      this.activeUser(tx, payload.sub, payload.deviceId),
    );
    if (user.role !== payload.role) {
      throw new UnauthorizedException(BAD_SESSION);
    }
    return { id: user.id, role: user.role, tenantId: user.tenantId };
  }

  /** Datos de la pantalla de bienvenida. */
  welcome(actor: Actor) {
    return this.database.withContext(dbContext(actor), async (tx) => {
      const [user] = await tx
        .select({
          id: users.id,
          username: users.username,
          fullName: users.fullName,
          role: users.role,
        })
        .from(users)
        .where(eq(users.id, actor.id));

      const [tenant] = actor.tenantId
        ? await tx
            .select({ id: tenants.id, name: tenants.name })
            .from(tenants)
            .where(eq(tenants.id, actor.tenantId))
        : [];

      const assigned = await tx
        .select({ id: pointsOfSale.id, name: pointsOfSale.name })
        .from(userPointsOfSale)
        .innerJoin(
          pointsOfSale,
          eq(pointsOfSale.id, userPointsOfSale.pointOfSaleId),
        )
        // Un punto de venta suspendido conserva la asignación, sin mostrarse.
        .where(
          and(
            eq(userPointsOfSale.userId, actor.id),
            eq(pointsOfSale.active, true),
          ),
        )
        .orderBy(asc(pointsOfSale.name));

      return {
        message: `Bienvenido, ${user.fullName}`,
        user,
        tenant: tenant ?? null,
        pointsOfSale: assigned,
        sessionSettings: await findUserSessionSettings(
          tx,
          actor.id,
          actor.tenantId,
        ),
      };
    });
  }

  private async rejectUnknown(secret: string, message: string): Promise<never> {
    await verify(await this.decoyHash, secret);
    throw new UnauthorizedException(message);
  }

  /**
   * Valida una contraseña o PIN. La fila del usuario queda bloqueada mientras
   * se verifica, así los intentos en paralelo no esquivan el límite de fallos.
   */
  private async attempt(
    scope: { tenantId: string | null },
    filter: ReturnType<typeof and>,
    secret: string,
    column: 'passwordHash' | 'pinHash',
    message: string,
    deviceId?: string,
  ) {
    const result = await this.database.withContext(
      dbContext(scope),
      async (
        tx,
      ): Promise<Attempt<Awaited<ReturnType<typeof this.openSession>>>> => {
        const [user] = await tx
          .select()
          .from(users)
          .where(filter)
          .for('update');
        const stored = user?.[column];
        if (!user || !stored) {
          await verify(await this.decoyHash, secret);
          return { ok: false, error: new UnauthorizedException(message) };
        }
        if (user.lockedUntil && user.lockedUntil > new Date()) {
          return {
            ok: false,
            error: new UnauthorizedException(LOCKED),
          };
        }
        if (!(await verify(stored, secret))) {
          // No se lanza aquí: la transacción debe confirmar el contador.
          await tx.execute(sql`SELECT auth_register_failed_login(${user.id})`);
          return { ok: false, error: new UnauthorizedException(message) };
        }
        const active = await this.activeUser(tx, user.id, deviceId);
        await tx.execute(
          sql`SELECT auth_register_successful_login(${user.id})`,
        );
        return {
          ok: true,
          value: await this.openSession(tx, active, deviceId),
        };
      },
    );
    if (!result.ok) throw result.error;
    return result.value;
  }

  private async activeUser(tx: Tx, userId: string, deviceId?: string) {
    const [row] = await tx
      .select({
        id: users.id,
        tenantId: users.tenantId,
        username: users.username,
        fullName: users.fullName,
        role: users.role,
        active: users.active,
        tenantStatus: tenants.status,
      })
      .from(users)
      .leftJoin(tenants, eq(tenants.id, users.tenantId))
      .where(eq(users.id, userId));
    if (!row) throw new UnauthorizedException(BAD_SESSION);
    if (!row.active) throw new ForbiddenException('Tu usuario está inactivo.');
    if (row.tenantStatus === 'suspended') {
      throw new ForbiddenException('Tu comercio está suspendido.');
    }
    if (deviceId) {
      const [device] = await tx
        .select({ id: devices.id })
        .from(devices)
        .where(and(eq(devices.id, deviceId), isNull(devices.revokedAt)));
      if (!device) throw new UnauthorizedException(BAD_DEVICE);
    }
    return {
      id: row.id,
      tenantId: row.tenantId,
      username: row.username,
      fullName: row.fullName,
      role: row.role,
    };
  }

  private async openSession(
    tx: Tx,
    user: Awaited<ReturnType<AuthService['activeUser']>>,
    deviceId?: string,
  ) {
    const refreshToken = newToken();
    const days = Number(process.env['REFRESH_TTL_DAYS'] || 30);
    await tx.insert(refreshTokens).values({
      tenantId: user.tenantId,
      userId: user.id,
      deviceId,
      tokenHash: hashToken(refreshToken),
      expiresAt: new Date(Date.now() + days * 24 * 60 * 60 * 1000),
    });
    const payload: AccessPayload = {
      sub: user.id,
      role: user.role,
      tenantId: user.tenantId,
      deviceId,
    };
    return {
      accessToken: await this.jwt.signAsync(payload),
      refreshToken,
      user,
      sessionSettings: await findUserSessionSettings(
        tx,
        user.id,
        user.tenantId,
      ),
    };
  }

  private async findDevicePin(token: string) {
    const { rows } = await this.database.db.execute<{
      id: string;
      tenant_id: string | null;
    }>(sql`SELECT * FROM auth_find_device_pin(${hashToken(token)})`);
    return rows[0];
  }

  private async findSession(token: string) {
    const { rows } = await this.database.db.execute<{
      id: string;
      tenant_id: string | null;
      user_id: string;
      device_id: string | null;
    }>(sql`SELECT * FROM auth_find_refresh_token(${hashToken(token)})`);
    return rows[0];
  }
}
