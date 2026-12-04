import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { hash } from '@node-rs/argon2';
import {
  pointsOfSale,
  refreshTokens,
  userDevicePins,
  userPointsOfSale,
  users,
  type Database,
  type Tx,
} from '@org/db';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { dbContext, type Actor } from '../access/actor';
import {
  assertCanChangeStatus,
  assertCanEditUser,
  assertCanManagePin,
  assertCanReceivePointOfSale,
  assertCanReceiveTenant,
  assertTenantVisible,
  resolveNewUserTenant,
} from '../access/policy';
import { InjectDatabase } from '../database/database.module';
import { findTenant } from '../tenants/tenants.service';
import type { CreateUserDto, ListUsersQuery, UpdateUserDto } from './users.dto';

type UserRow = typeof users.$inferSelect;

/** Nunca se devuelven los hashes. */
function toView({
  passwordHash: _password,
  pinHash,
  failedAttempts: _attempts,
  lockedUntil: _locked,
  idleLogout: _idleLogout,
  idleMinutes: _idleMinutes,
  ...user
}: UserRow) {
  return { ...user, hasPin: pinHash !== null };
}

/** Con RLS, un usuario de otro comercio simplemente no existe. */
async function findUser(tx: Tx, id: string) {
  const [user] = await tx
    .select()
    .from(users)
    .where(eq(users.id, id))
    .for('update');
  if (!user) throw new NotFoundException('Usuario no encontrado.');
  return user;
}

async function assignedPointsOfSale(tx: Tx, userIds: string[]) {
  if (!userIds.length) return [];
  return tx
    .select({
      userId: userPointsOfSale.userId,
      id: pointsOfSale.id,
      name: pointsOfSale.name,
    })
    .from(userPointsOfSale)
    .innerJoin(
      pointsOfSale,
      eq(pointsOfSale.id, userPointsOfSale.pointOfSaleId),
    )
    .where(inArray(userPointsOfSale.userId, userIds))
    .orderBy(asc(pointsOfSale.name));
}

async function withPointsOfSale(tx: Tx, rows: UserRow[]) {
  const assigned = await assignedPointsOfSale(
    tx,
    rows.map((user) => user.id),
  );
  return rows.map((user) => ({
    ...toView(user),
    pointsOfSale: assigned
      .filter((item) => item.userId === user.id)
      .map(({ id, name }) => ({ id, name })),
  }));
}

async function assign(tx: Tx, user: UserRow, pointOfSaleId: string) {
  assertCanReceivePointOfSale(user);
  const [pointOfSale] = await tx
    .select()
    .from(pointsOfSale)
    .where(eq(pointsOfSale.id, pointOfSaleId));
  if (!pointOfSale) {
    throw new NotFoundException('Punto de venta no encontrado.');
  }
  if (!user.tenantId || pointOfSale.tenantId !== user.tenantId) {
    throw new BadRequestException(
      'El punto de venta pertenece a otro comercio: un vendedor solo puede asignarse a puntos de venta de su propio comercio.',
    );
  }
  if (!pointOfSale.active) {
    throw new BadRequestException('El punto de venta está inactivo.');
  }
  await tx.insert(userPointsOfSale).values({
    tenantId: user.tenantId,
    userId: user.id,
    pointOfSaleId,
  });
}

async function replacePointsOfSale(tx: Tx, user: UserRow, ids: string[]) {
  assertCanReceivePointOfSale(user);
  const current = (await assignedPointsOfSale(tx, [user.id])).map(
    (item) => item.id,
  );
  const removed = current.filter((id) => !ids.includes(id));
  if (removed.length) {
    await tx
      .delete(userPointsOfSale)
      .where(
        and(
          eq(userPointsOfSale.userId, user.id),
          inArray(userPointsOfSale.pointOfSaleId, removed),
        ),
      );
  }
  // Las que ya tenía no se vuelven a validar ni a insertar.
  for (const id of ids.filter((id) => !current.includes(id))) {
    await assign(tx, user, id);
  }
}

@Injectable()
export class UsersService {
  constructor(@InjectDatabase() private readonly database: Database) {}

  async create(actor: Actor, data: CreateUserDto) {
    const tenantId = resolveNewUserTenant(actor, data);
    const passwordHash = await hash(data.password);
    const pinHash = data.pin ? await hash(data.pin) : null;

    return this.database.withContext(dbContext(actor), async (tx) => {
      await findTenant(tx, tenantId);
      const [user] = await tx
        .insert(users)
        .values({
          tenantId,
          username: data.username,
          fullName: data.fullName,
          role: data.role,
          passwordHash,
          pinHash,
        })
        .returning();
      for (const pointOfSaleId of data.pointOfSaleIds ?? []) {
        await assign(tx, user, pointOfSaleId);
      }
      const [view] = await withPointsOfSale(tx, [user]);
      return view;
    });
  }

  list(actor: Actor, query: ListUsersQuery) {
    if (query.tenantId) assertTenantVisible(actor, query.tenantId);
    return this.database.withContext(dbContext(actor), async (tx) => {
      const rows = await tx
        .select()
        .from(users)
        .where(
          and(
            query.tenantId ? eq(users.tenantId, query.tenantId) : undefined,
            query.role ? eq(users.role, query.role) : undefined,
          ),
        )
        .orderBy(asc(users.username));
      return withPointsOfSale(tx, rows);
    });
  }

  get(actor: Actor, id: string) {
    return this.database.withContext(dbContext(actor), async (tx) => {
      const [view] = await withPointsOfSale(tx, [await findUser(tx, id)]);
      return view;
    });
  }

  /** Todos los cambios se aplican juntos, o ninguno. */
  update(actor: Actor, id: string, data: UpdateUserDto) {
    return this.database.withContext(dbContext(actor), async (tx) => {
      const current = await findUser(tx, id);
      assertCanEditUser(actor, current);

      const moves =
        data.tenantId !== undefined && data.tenantId !== current.tenantId;
      if (moves) {
        if (actor.role !== 'platform_admin') {
          throw new ForbiddenException(
            'Solo el administrador global puede asignar una tienda a un usuario.',
          );
        }
        assertCanReceiveTenant(current);
        await findTenant(tx, data.tenantId as string);
      }
      const toggles =
        data.active !== undefined && data.active !== current.active;

      const [user] = await tx
        .update(users)
        .set({
          username: data.username,
          fullName: data.fullName,
          tenantId: data.tenantId,
          active: data.active,
          ...(toggles ? { failedAttempts: 0, lockedUntil: null } : {}),
          updatedAt: new Date(),
        })
        .where(eq(users.id, id))
        .returning();
      if (moves || (toggles && !user.active)) await closeSessions(tx, id);
      // El PIN queda ligado al comercio anterior: se vuelve a configurar.
      if (moves) await removeDevicePins(tx, id);
      if (data.pointOfSaleIds) {
        await replacePointsOfSale(tx, user, data.pointOfSaleIds);
      }
      const [view] = await withPointsOfSale(tx, [user]);
      return view;
    });
  }

  /** Cambia la contraseña, desbloquea y cierra las sesiones abiertas. */
  async resetPassword(actor: Actor, id: string, password: string) {
    const passwordHash = await hash(password);
    await this.database.withContext(dbContext(actor), async (tx) => {
      assertCanEditUser(actor, await findUser(tx, id));
      await tx
        .update(users)
        .set({
          passwordHash,
          failedAttempts: 0,
          lockedUntil: null,
          updatedAt: new Date(),
        })
        .where(eq(users.id, id));
      await closeSessions(tx, id);
      await removeDevicePins(tx, id);
    });
  }

  setStatus(actor: Actor, id: string, active: boolean) {
    return this.database.withContext(dbContext(actor), async (tx) => {
      assertCanChangeStatus(actor, await findUser(tx, id));
      const [user] = await tx
        .update(users)
        .set({
          active,
          failedAttempts: 0,
          lockedUntil: null,
          updatedAt: new Date(),
        })
        .where(eq(users.id, id))
        .returning();
      if (!active) await closeSessions(tx, id);
      const [view] = await withPointsOfSale(tx, [user]);
      return view;
    });
  }

  /** Asigna o reinicia el PIN; también desbloquea y cierra las sesiones. */
  async setPin(actor: Actor, id: string, pin: string) {
    const pinHash = await hash(pin);
    await this.database.withContext(dbContext(actor), async (tx) => {
      assertCanManagePin(actor, await findUser(tx, id));
      await tx
        .update(users)
        .set({
          pinHash,
          failedAttempts: 0,
          lockedUntil: null,
          updatedAt: new Date(),
        })
        .where(eq(users.id, id));
      await closeSessions(tx, id);
    });
  }

  /** Asigna la tienda (comercio) de un administrador de comercio. */
  assignTenant(actor: Actor, id: string, tenantId: string) {
    return this.database.withContext(dbContext(actor), async (tx) => {
      const current = await findUser(tx, id);
      assertCanReceiveTenant(current);
      await findTenant(tx, tenantId);
      if (current.tenantId === tenantId) {
        throw new BadRequestException(
          'El administrador ya pertenece a ese comercio.',
        );
      }
      // Pertenece a un solo comercio: la asignación reemplaza la anterior.
      await closeSessions(tx, id);
      await removeDevicePins(tx, id);
      const [user] = await tx
        .update(users)
        .set({ tenantId, updatedAt: new Date() })
        .where(eq(users.id, id))
        .returning();
      const [view] = await withPointsOfSale(tx, [user]);
      return view;
    });
  }

  assignPointOfSale(actor: Actor, id: string, pointOfSaleId: string) {
    return this.database.withContext(dbContext(actor), async (tx) => {
      const user = await findUser(tx, id);
      await assign(tx, user, pointOfSaleId);
      const [view] = await withPointsOfSale(tx, [user]);
      return view;
    });
  }

  async unassignPointOfSale(actor: Actor, id: string, pointOfSaleId: string) {
    await this.database.withContext(dbContext(actor), async (tx) => {
      await findUser(tx, id);
      const removed = await tx
        .delete(userPointsOfSale)
        .where(
          and(
            eq(userPointsOfSale.userId, id),
            eq(userPointsOfSale.pointOfSaleId, pointOfSaleId),
          ),
        )
        .returning({ userId: userPointsOfSale.userId });
      if (!removed.length) {
        throw new NotFoundException(
          'El usuario no está asignado a ese punto de venta.',
        );
      }
    });
  }
}

function removeDevicePins(tx: Tx, userId: string) {
  return tx.delete(userDevicePins).where(eq(userDevicePins.userId, userId));
}

function closeSessions(tx: Tx, userId: string) {
  return tx.delete(refreshTokens).where(eq(refreshTokens.userId, userId));
}
