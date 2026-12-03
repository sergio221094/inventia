import { Injectable, NotFoundException } from '@nestjs/common';
import { pointsOfSale, tenants, type Database, type Tx } from '@org/db';
import { asc, eq } from 'drizzle-orm';
import { dbContext, type Actor } from '../access/actor';
import { assertTenantVisible } from '../access/policy';
import { InjectDatabase } from '../database/database.module';
import type {
  CreatePointOfSaleDto,
  CreateTenantDto,
  UpdateTenantDto,
} from './tenants.dto';

export async function findTenant(tx: Tx, id: string) {
  const [tenant] = await tx.select().from(tenants).where(eq(tenants.id, id));
  if (!tenant) throw new NotFoundException('Comercio no encontrado.');
  return tenant;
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
