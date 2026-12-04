import { Injectable, NotFoundException } from '@nestjs/common';
import { pointsOfSale, tenants, type Database, type Tx } from '@org/db';
import { asc, eq } from 'drizzle-orm';
import { dbContext, type Actor } from '../access/actor';
import { assertTenantVisible } from '../access/policy';
import { InjectDatabase } from '../database/database.module';
import type {
  CreatePointOfSaleDto,
  CreateTenantDto,
  UpdatePointOfSaleDto,
  UpdateTenantDto,
} from './tenants.dto';

export async function findTenant(tx: Tx, id: string) {
  const [tenant] = await tx.select().from(tenants).where(eq(tenants.id, id));
  if (!tenant) throw new NotFoundException('Comercio no encontrado.');
  return tenant;
}

function selectPointsOfSale(tx: Tx) {
  return tx
    .select({
      id: pointsOfSale.id,
      name: pointsOfSale.name,
      address: pointsOfSale.address,
      active: pointsOfSale.active,
      tenantId: pointsOfSale.tenantId,
      tenantName: tenants.name,
    })
    .from(pointsOfSale)
    .innerJoin(tenants, eq(tenants.id, pointsOfSale.tenantId));
}

/** Con RLS, un punto de venta de otro comercio simplemente no existe. */
async function findPointOfSale(tx: Tx, id: string) {
  const [point] = await selectPointsOfSale(tx).where(eq(pointsOfSale.id, id));
  if (!point) throw new NotFoundException('Punto de venta no encontrado.');
  return point;
}

@Injectable()
export class TenantsService {
  constructor(@InjectDatabase() private readonly database: Database) {}

  create(actor: Actor, data: CreateTenantDto) {
    return this.database.withContext(dbContext(actor), async (tx) => {
      const [tenant] = await tx.insert(tenants).values(data).returning();
      return tenant;
    });
  }

  /** RLS limita el resultado: un administrador de comercio solo ve el suyo. */
  list(actor: Actor) {
    return this.database.withContext(dbContext(actor), (tx) =>
      tx.select().from(tenants).orderBy(asc(tenants.name)),
    );
  }

  get(actor: Actor, id: string) {
    assertTenantVisible(actor, id);
    return this.database.withContext(dbContext(actor), (tx) =>
      findTenant(tx, id),
    );
  }

  update(
    actor: Actor,
    id: string,
    data: UpdateTenantDto & { status?: 'active' | 'suspended' },
  ) {
    return this.database.withContext(dbContext(actor), async (tx) => {
      const [tenant] = await tx
        .update(tenants)
        .set({ ...data, updatedAt: new Date() })
        .where(eq(tenants.id, id))
        .returning();
      if (!tenant) throw new NotFoundException('Comercio no encontrado.');
      return tenant;
    });
  }

  createPointOfSale(
    actor: Actor,
    tenantId: string,
    data: CreatePointOfSaleDto,
  ) {
    return this.database.withContext(dbContext(actor), async (tx) => {
      await findTenant(tx, tenantId);
      const [pointOfSale] = await tx
        .insert(pointsOfSale)
        .values({ ...data, tenantId })
        .returning();
      return pointOfSale;
    });
  }

  /** Todos los visibles, con su comercio. RLS limita el resultado. */
  listAllPointsOfSale(actor: Actor) {
    return this.database.withContext(dbContext(actor), (tx) =>
      selectPointsOfSale(tx).orderBy(asc(tenants.name), asc(pointsOfSale.name)),
    );
  }

  getPointOfSale(actor: Actor, id: string) {
    return this.database.withContext(dbContext(actor), (tx) =>
      findPointOfSale(tx, id),
    );
  }

  /** El comercio no cambia: las asignaciones dependen de él. */
  updatePointOfSale(actor: Actor, id: string, data: UpdatePointOfSaleDto) {
    return this.database.withContext(dbContext(actor), async (tx) => {
      await findPointOfSale(tx, id);
      await tx
        .update(pointsOfSale)
        .set({ ...data, updatedAt: new Date() })
        .where(eq(pointsOfSale.id, id));
      return findPointOfSale(tx, id);
    });
  }

  listPointsOfSale(actor: Actor, tenantId: string) {
    assertTenantVisible(actor, tenantId);
    return this.database.withContext(dbContext(actor), async (tx) => {
      await findTenant(tx, tenantId);
      return tx
        .select()
        .from(pointsOfSale)
        .where(eq(pointsOfSale.tenantId, tenantId))
        .orderBy(asc(pointsOfSale.name));
    });
  }
}
