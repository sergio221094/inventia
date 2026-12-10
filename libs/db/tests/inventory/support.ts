import { eq, inArray } from 'drizzle-orm';
import {
  createDatabase,
  inventoryLots,
  inventoryLotUnits,
  pointsOfSale,
  productPriceHistory,
  products,
  stockImports,
  stockMovements,
  tenants,
  type Tx,
} from '../../src';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Falta ${name} (revisa el .env de la raíz)`);
  return value;
}

/** Dueño de las tablas: sin RLS; sirve para preparar y limpiar datos. */
export const owner = createDatabase(required('DATABASE_URL_OWNER'));
/** Usuario de la API: sujeto a RLS y a los permisos reales. */
export const app = createDatabase(required('DATABASE_URL_APP'));

const createdTenants: string[] = [];
const defaultPos = new Map<string, string>();

/** Comercio de prueba, con una sede por defecto (`pos(tenantId)`). */
export async function newTenant(): Promise<string> {
  const [tenant] = await owner.db
    .insert(tenants)
    .values({ name: `inv-test-${Math.random().toString(36).slice(2, 8)}` })
    .returning({ id: tenants.id });
  createdTenants.push(tenant.id);
  defaultPos.set(tenant.id, await newPointOfSale(tenant.id, 'Sede principal'));
  return tenant.id;
}

/** Sede adicional de un comercio de prueba. */
export async function newPointOfSale(
  tenantId: string,
  name: string,
  active = true,
): Promise<string> {
  const [row] = await owner.db
    .insert(pointsOfSale)
    .values({ tenantId, name, active })
    .returning({ id: pointsOfSale.id });
  return row.id;
}

/** Sede por defecto del comercio de prueba. */
export function pos(tenantId: string): string {
  const id = defaultPos.get(tenantId);
  if (!id) throw new Error(`El comercio ${tenantId} no tiene sede de prueba`);
  return id;
}

/** Transacción de la API limitada a un comercio (RLS activo). */
export function inTenant<T>(tenantId: string, work: (tx: Tx) => Promise<T>) {
  return app.withContext({ tenantId }, work);
}

/** Borra todo lo que crearon las pruebas, en orden de dependencias. */
export async function cleanup(): Promise<void> {
  if (createdTenants.length) {
    const ids = createdTenants.splice(0);
    await owner.db
      .delete(inventoryLotUnits)
      .where(inArray(inventoryLotUnits.tenantId, ids));
    await owner.db
      .delete(stockMovements)
      .where(inArray(stockMovements.tenantId, ids));
    await owner.db
      .delete(inventoryLots)
      .where(inArray(inventoryLots.tenantId, ids));
    await owner.db
      .delete(stockImports)
      .where(inArray(stockImports.tenantId, ids));
    await owner.db
      .delete(productPriceHistory)
      .where(inArray(productPriceHistory.tenantId, ids));
    await owner.db.delete(products).where(inArray(products.tenantId, ids));
    await owner.db
      .delete(pointsOfSale)
      .where(inArray(pointsOfSale.tenantId, ids));
    ids.forEach((id) => defaultPos.delete(id));
    await owner.db.delete(tenants).where(inArray(tenants.id, ids));
  }
}

export async function closeAll(): Promise<void> {
  await cleanup();
  await Promise.all([owner.close(), app.close()]);
}

/** Fecha fija para que las pruebas no dependan del día en que corren. */
export const TODAY = '2026-12-09';

export async function rowCounts(tenantId: string) {
  const [lots, movements] = await Promise.all([
    owner.db
      .select()
      .from(inventoryLots)
      .where(eq(inventoryLots.tenantId, tenantId)),
    owner.db
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.tenantId, tenantId)),
  ]);
  return { lots: lots.length, movements: movements.length };
}

/** Nombre de la restricción violada (Drizzle envuelve el error de pg en `cause`). */
export async function violatedConstraint(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    const e = error as {
      constraint?: string;
      code?: string;
      cause?: { constraint?: string; code?: string };
    };
    return {
      constraint: e.cause?.constraint ?? e.constraint,
      code: e.cause?.code ?? e.code,
    };
  }
  throw new Error('Se esperaba que la base de datos rechazara la operación');
}

export async function importCount(tenantId: string) {
  const rows = await owner.db
    .select()
    .from(stockImports)
    .where(eq(stockImports.tenantId, tenantId));
  return rows.length;
}
