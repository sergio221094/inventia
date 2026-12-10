import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  inArray,
  sql,
  type SQL,
} from 'drizzle-orm';
import {
  inventoryLots,
  inventoryLotUnits,
  pointsOfSale,
  productPriceHistory,
  products,
  stockMovements,
  users,
} from '../../schema';
import type { Tx } from '../database';
import { InventoryError } from './errors';

export type Product = typeof products.$inferSelect;
export type Lot = typeof inventoryLots.$inferSelect;
export type StockMovement = typeof stockMovements.$inferSelect;
export type LotUnit = typeof inventoryLotUnits.$inferSelect;
export type ProductPriceChange = typeof productPriceHistory.$inferSelect;

/**
 * Reglas del inventario por lotes. Todas las funciones deben llamarse dentro de
 * una transacción (p. ej. `database.withContext(...)`): si cualquier paso falla
 * y la excepción sale, se revierten lote y movimiento juntos.
 *
 * Reglas resumidas (detalle en docs/inventory-lots.md):
 *  - El stock de un producto nunca se guarda: se suma de sus lotes activos.
 *  - `current_quantity` de un lote solo cambia junto con un movimiento.
 *  - Misma tanda (mismo costo y vencimiento) → mismo lote; otro costo u otro
 *    vencimiento → lote nuevo.
 *  - Lote en 0 → `depleted` (se conserva para trazabilidad); vuelve a `active`
 *    si recibe unidades.
 *  - Salidas por FEFO: primero el que vence antes; nunca de lotes vencidos o bloqueados.
 *  - Cada punto de venta tiene su inventario independiente: un lote pertenece a
 *    una sola sede, el mismo código de lote puede repetirse en sedes distintas y
 *    las entradas y salidas siempre indican la sede. El catálogo de productos,
 *    en cambio, es del comercio.
 */

// ---------- Utilidades ----------

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function assertDate(value: string, field: string): string {
  const valid =
    DATE_RE.test(value) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
  if (!valid) {
    throw new InventoryError('INVALID_INPUT', `${field} debe ser AAAA-MM-DD`);
  }
  return value;
}

function assertPositiveInt(value: number, field: string): number {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new InventoryError(
      'INVALID_INPUT',
      `${field} debe ser un entero positivo`,
    );
  }
  return value;
}

/** Costo con 4 decimales, como lo guarda numeric(14,4). */
function normalizeCost(value: number): string {
  if (!Number.isFinite(value) || value < 0 || value >= 1e10) {
    throw new InventoryError(
      'INVALID_INPUT',
      'unitCost debe ser un número mayor o igual a 0',
    );
  }
  return value.toFixed(4);
}

/** Monto en dinero con 2 decimales (costo de la tanda, costos adicionales). */
function normalizeAmount(value: number, field: string): string {
  if (!Number.isFinite(value) || value < 0 || value >= 1e12) {
    throw new InventoryError(
      'INVALID_INPUT',
      `${field} debe ser un número mayor o igual a 0`,
    );
  }
  return value.toFixed(2);
}

/** Valor de venta con 2 decimales, como lo guarda numeric(14,2); debe ser > 0. */
function normalizePrice(value: number): string {
  if (!Number.isFinite(value) || value <= 0 || value >= 1e12) {
    throw new InventoryError(
      'INVALID_INPUT',
      'salePrice debe ser un número mayor que 0',
    );
  }
  return value.toFixed(2);
}

function cleanText(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/** Restricción única violada, venga o no envuelta por Drizzle. */
function violatedConstraint(error: unknown): string | undefined {
  const e = error as { constraint?: string; cause?: { constraint?: string } };
  return e?.cause?.constraint ?? e?.constraint;
}

/**
 * La sede debe existir en el comercio. Las entradas, además, exigen que esté
 * activa (`mustBeActive`): no se mete mercancía a una sede cerrada.
 */
export async function assertPointOfSale(
  tx: Tx,
  tenantId: string,
  pointOfSaleId: string | undefined,
  mustBeActive = false,
): Promise<string> {
  if (!pointOfSaleId) {
    throw new InventoryError(
      'POINT_OF_SALE_REQUIRED',
      'Indica el punto de venta (sede) de las existencias',
    );
  }
  const [pos] = await tx
    .select({ id: pointsOfSale.id, active: pointsOfSale.active })
    .from(pointsOfSale)
    .where(
      and(
        eq(pointsOfSale.tenantId, tenantId),
        eq(pointsOfSale.id, pointOfSaleId),
      ),
    );
  if (!pos) {
    throw new InventoryError(
      'POINT_OF_SALE_NOT_FOUND',
      'El punto de venta no existe en este comercio',
    );
  }
  if (mustBeActive && !pos.active) {
    throw new InventoryError(
      'POINT_OF_SALE_INACTIVE',
      'El punto de venta está inactivo',
    );
  }
  return pos.id;
}

async function lockProduct(
  tx: Tx,
  tenantId: string,
  productId: string,
  /** false: solo verifica que exista, sin bloquear la fila (lecturas). */
  forUpdate = true,
): Promise<Product> {
  // FOR UPDATE serializa las entradas de un mismo producto: dos recepciones
  // simultáneas no pueden crear lotes duplicados.
  const query = tx
    .select()
    .from(products)
    .where(and(eq(products.tenantId, tenantId), eq(products.id, productId)));
  const [product] = forUpdate ? await query.for('update') : await query;
  if (!product) {
    throw new InventoryError('PRODUCT_NOT_FOUND', 'El producto no existe');
  }
  return product;
}

/**
 * Bloquea varios productos en orden de id. Quien procese lotes de ítems debe
 * llamarlo antes de empezar: así dos lotes simultáneos que tocan los mismos
 * productos nunca se esperan en cruz (interbloqueo).
 */
export async function lockProducts(
  tx: Tx,
  tenantId: string,
  productIds: string[],
): Promise<Product[]> {
  if (!productIds.length) return [];
  return tx
    .select()
    .from(products)
    .where(
      and(eq(products.tenantId, tenantId), inArray(products.id, productIds)),
    )
    .orderBy(asc(products.id))
    .for('update');
}

export interface ProductRef {
  productId?: string;
  sku?: string;
  barcode?: string;
}

/** Resuelve un producto por id, SKU o código de barras (exactamente uno). */
export async function findProduct(
  tx: Tx,
  tenantId: string,
  ref: ProductRef,
): Promise<Product> {
  const sku = cleanText(ref.sku);
  const barcode = cleanText(ref.barcode);
  const given = [ref.productId, sku, barcode].filter(Boolean);
  if (given.length !== 1) {
    throw new InventoryError(
      'INVALID_INPUT',
      'Indica el producto con exactamente uno de: productId, sku o barcode',
    );
  }
  const column = ref.productId
    ? eq(products.id, ref.productId)
    : sku
      ? eq(products.sku, sku)
      : eq(products.barcode, barcode as string);
  const [product] = await tx
    .select()
    .from(products)
    .where(and(eq(products.tenantId, tenantId), column));
  if (!product) {
    const what = ref.productId ? 'id' : sku ? 'SKU' : 'código de barras';
    throw new InventoryError(
      'PRODUCT_NOT_FOUND',
      `No existe un producto con ese ${what}`,
    );
  }
  return product;
}

async function findLot(
  tx: Tx,
  tenantId: string,
  lotId: string,
): Promise<Lot | undefined> {
  const [lot] = await tx
    .select()
    .from(inventoryLots)
    .where(
      and(eq(inventoryLots.tenantId, tenantId), eq(inventoryLots.id, lotId)),
    );
  return lot;
}

/**
 * Suma `delta` al lote de forma atómica y deja el estado coherente:
 * llega a 0 → `depleted`; recibe unidades estando agotado → `active`.
 * Si dejaría el saldo negativo no toca nada y devuelve undefined.
 */
async function applyDelta(
  tx: Tx,
  tenantId: string,
  lotId: string,
  delta: number,
  alsoInitial: boolean,
): Promise<Lot | undefined> {
  const [lot] = await tx
    .update(inventoryLots)
    .set({
      currentQuantity: sql`${inventoryLots.currentQuantity} + ${delta}`,
      initialQuantity: alsoInitial
        ? sql`${inventoryLots.initialQuantity} + ${delta}`
        : inventoryLots.initialQuantity,
      status: sql`CASE
        WHEN ${inventoryLots.currentQuantity} + ${delta} = 0 THEN 'depleted'::lot_status
        WHEN ${inventoryLots.status} = 'depleted' THEN 'active'::lot_status
        ELSE ${inventoryLots.status} END`,
      updatedAt: sql`now()`,
    })
    .where(
      and(
        eq(inventoryLots.tenantId, tenantId),
        eq(inventoryLots.id, lotId),
        sql`${inventoryLots.currentQuantity} + ${delta} >= 0`,
      ),
    )
    .returning();
  return lot;
}

/** Entrada que proviene de la fila `importRow` de un archivo importado. */
export interface MovementOrigin {
  importId: string;
  importRow: number;
}

async function recordMovement(
  tx: Tx,
  lot: Lot,
  values: {
    type: StockMovement['type'];
    delta: number;
    reason?: string | null;
    reference?: string | null;
    createdBy?: string | null;
    origin?: MovementOrigin;
    /** AAAA-MM-DD; sin él, hoy (valor por defecto de la base). */
    entryDate?: string;
    /** Solo entradas: desglose del costo digitado (ver stock_movements.lot_cost). */
    costs?: { lotCost: string; additionalCosts: string };
  },
): Promise<StockMovement> {
  const [movement] = await tx
    .insert(stockMovements)
    .values({
      tenantId: lot.tenantId,
      productId: lot.productId,
      pointOfSaleId: lot.pointOfSaleId,
      lotId: lot.id,
      type: values.type,
      quantityDelta: values.delta,
      quantityAfter: lot.currentQuantity,
      unitCost: lot.unitCost,
      reason: cleanText(values.reason),
      reference: cleanText(values.reference),
      createdBy: values.createdBy ?? null,
      source: values.origin ? 'import' : 'manual',
      importId: values.origin?.importId ?? null,
      importRow: values.origin?.importRow ?? null,
      ...(values.entryDate ? { entryDate: values.entryDate } : {}),
      ...(values.costs ?? {}),
    })
    .returning();
  return movement;
}

// ---------- Productos ----------

export interface CreateProductInput {
  sku: string;
  name: string;
  barcode?: string | null;
  description?: string | null;
  unit?: string;
  tracksExpiration?: boolean;
  tracksLots?: boolean;
  attributes?: Record<string, unknown>;
  /**
   * Valor de venta inicial; queda como primera fila del historial. La API lo
   * exige; aquí es opcional para cargas internas y datos previos al campo.
   */
  salePrice?: number;
  /** Usuario que crea el producto (para el historial de valores). */
  createdBy?: string | null;
}

export async function createProduct(
  tx: Tx,
  tenantId: string,
  input: CreateProductInput,
): Promise<Product> {
  const sku = cleanText(input.sku);
  const name = cleanText(input.name);
  if (!sku || !name) {
    throw new InventoryError('INVALID_INPUT', 'sku y name son obligatorios');
  }
  const salePrice =
    input.salePrice === undefined ? null : normalizePrice(input.salePrice);
  let product: Product;
  try {
    [product] = await tx
      .insert(products)
      .values({
        tenantId,
        sku,
        name,
        barcode: cleanText(input.barcode),
        description: cleanText(input.description),
        unit: cleanText(input.unit) ?? 'unit',
        tracksExpiration: input.tracksExpiration ?? false,
        tracksLots: input.tracksLots ?? false,
        attributes: input.attributes ?? {},
        salePrice,
      })
      .returning();
  } catch (error) {
    throw translateProductError(error, sku, input.barcode) ?? error;
  }
  if (salePrice) {
    await tx.insert(productPriceHistory).values({
      tenantId,
      productId: product.id,
      salePrice,
      changedBy: input.createdBy ?? null,
    });
  }
  return product;
}

export interface ChangePriceInput {
  salePrice: number;
  /** Motivo opcional (promoción, ajuste de proveedor…). */
  reason?: string | null;
  changedBy?: string | null;
}

/**
 * Único camino para cambiar el valor de venta: actualiza el vigente y agrega
 * una fila al historial en la misma transacción, con el producto bloqueado para
 * que dos cambios simultáneos no pierdan el valor anterior.
 */
export async function changeProductPrice(
  tx: Tx,
  tenantId: string,
  productId: string,
  input: ChangePriceInput,
): Promise<Product> {
  const current = await lockProduct(tx, tenantId, productId);
  const salePrice = normalizePrice(input.salePrice);
  if (
    current.salePrice !== null &&
    Number(current.salePrice) === Number(salePrice)
  ) {
    throw new InventoryError(
      'PRICE_UNCHANGED',
      'El nuevo valor de venta es igual al actual',
    );
  }
  const [product] = await tx
    .update(products)
    .set({ salePrice, updatedAt: sql`now()` })
    .where(and(eq(products.tenantId, tenantId), eq(products.id, productId)))
    .returning();
  await tx.insert(productPriceHistory).values({
    tenantId,
    productId,
    salePrice,
    previousPrice: current.salePrice,
    reason: cleanText(input.reason),
    changedBy: input.changedBy ?? null,
  });
  return product;
}

export type PriceHistoryEntry = ProductPriceChange & {
  /** Nombre de quien hizo el cambio; nulo si no se registró o no es visible. */
  changedByName: string | null;
};

/** Valores que ha tenido el producto, del más reciente al más antiguo. */
/**
 * Unidades de medida que ya usan los productos del comercio, sin repetir y en
 * orden alfabético. Sirven para sugerirlas al crear o modificar un producto.
 */
export async function listProductUnits(
  tx: Tx,
  tenantId: string,
): Promise<string[]> {
  const rows = await tx
    .selectDistinct({ unit: products.unit })
    .from(products)
    .where(eq(products.tenantId, tenantId))
    .orderBy(asc(products.unit));
  return rows.map((r) => r.unit);
}

export async function listPriceHistory(
  tx: Tx,
  tenantId: string,
  productId: string,
): Promise<PriceHistoryEntry[]> {
  await lockProduct(tx, tenantId, productId, false);
  const rows = await tx
    .select({ change: productPriceHistory, changedByName: users.fullName })
    .from(productPriceHistory)
    .leftJoin(users, eq(users.id, productPriceHistory.changedBy))
    .where(
      and(
        eq(productPriceHistory.tenantId, tenantId),
        eq(productPriceHistory.productId, productId),
      ),
    )
    .orderBy(desc(productPriceHistory.createdAt), desc(productPriceHistory.id));
  return rows.map((row) => ({
    ...row.change,
    changedByName: row.changedByName ?? null,
  }));
}

function translateProductError(
  error: unknown,
  sku?: string | null,
  barcode?: string | null,
): InventoryError | undefined {
  const constraint = violatedConstraint(error);
  if (constraint === 'products_tenant_sku_uq') {
    return new InventoryError(
      'DUPLICATE_SKU',
      `Ya existe el SKU ${sku ?? ''}`.trim(),
    );
  }
  if (constraint === 'products_tenant_barcode_uq') {
    return new InventoryError(
      'DUPLICATE_BARCODE',
      `Ya existe un producto con el código de barras ${cleanText(barcode) ?? ''}`.trim(),
    );
  }
  return undefined;
}

/** Un producto con existencias (activas o bloqueadas) no se puede desactivar. */
export async function setProductActive(
  tx: Tx,
  tenantId: string,
  productId: string,
  active: boolean,
): Promise<Product> {
  await lockProduct(tx, tenantId, productId);
  if (!active) {
    const stock = await getProductStock(tx, tenantId, productId);
    if (stock.onHand + stock.blocked > 0) {
      throw new InventoryError(
        'PRODUCT_HAS_STOCK',
        'No se puede desactivar un producto con existencias',
      );
    }
  }
  const [product] = await tx
    .update(products)
    .set({ active, updatedAt: sql`now()` })
    .where(and(eq(products.tenantId, tenantId), eq(products.id, productId)))
    .returning();
  return product;
}

export interface UpdateProductInput {
  sku?: string;
  name?: string;
  /** null borra el código de barras. */
  barcode?: string | null;
  description?: string | null;
  unit?: string;
  tracksExpiration?: boolean;
  tracksLots?: boolean;
  attributes?: Record<string, unknown>;
}

/** Solo cambia los campos presentes. Las existencias no se tocan desde aquí. */
export async function updateProduct(
  tx: Tx,
  tenantId: string,
  productId: string,
  input: UpdateProductInput,
): Promise<Product> {
  const current = await lockProduct(tx, tenantId, productId);
  const values: Partial<typeof products.$inferInsert> = {};
  if (input.sku !== undefined) {
    const sku = cleanText(input.sku);
    if (!sku)
      throw new InventoryError('INVALID_INPUT', 'sku no puede estar vacío');
    values.sku = sku;
  }
  if (input.name !== undefined) {
    const name = cleanText(input.name);
    if (!name)
      throw new InventoryError('INVALID_INPUT', 'name no puede estar vacío');
    values.name = name;
  }
  if (input.barcode !== undefined) values.barcode = cleanText(input.barcode);
  if (input.description !== undefined) {
    values.description = cleanText(input.description);
  }
  if (input.unit !== undefined) {
    const unit = cleanText(input.unit);
    if (!unit)
      throw new InventoryError('INVALID_INPUT', 'unit no puede estar vacío');
    values.unit = unit;
  }
  if (input.tracksExpiration !== undefined) {
    values.tracksExpiration = input.tracksExpiration;
  }
  if (input.tracksLots !== undefined) values.tracksLots = input.tracksLots;
  if (input.attributes !== undefined) values.attributes = input.attributes;
  if (!Object.keys(values).length) return current;

  try {
    const [product] = await tx
      .update(products)
      .set({ ...values, updatedAt: sql`now()` })
      .where(and(eq(products.tenantId, tenantId), eq(products.id, productId)))
      .returning();
    return product;
  } catch (error) {
    throw translateProductError(error, values.sku, values.barcode) ?? error;
  }
}

export interface ListProductsOptions {
  /** Texto libre: coincide con nombre, SKU o código de barras (sin distinguir mayúsculas). */
  search?: string;
  active?: boolean;
  /** Stock de esa sede; sin él, el de todas las sedes del comercio. */
  pointOfSaleId?: string;
  limit?: number;
  offset?: number;
}

export type ProductWithStock = Product & { onHand: number };

/** Productos con su stock activo; `total` ignora la paginación. */
export async function listProducts(
  tx: Tx,
  tenantId: string,
  options: ListProductsOptions = {},
): Promise<{ items: ProductWithStock[]; total: number }> {
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
  const offset = Math.max(options.offset ?? 0, 0);
  if (options.pointOfSaleId) {
    await assertPointOfSale(tx, tenantId, options.pointOfSaleId);
  }
  const term = cleanText(options.search);
  // Se escapan % y _ para que el texto del usuario se busque literal.
  const pattern = term ? `%${term.replace(/[\\%_]/g, '\\$&')}%` : null;

  const filters: (SQL | undefined)[] = [
    eq(products.tenantId, tenantId),
    options.active === undefined
      ? undefined
      : eq(products.active, options.active),
    pattern
      ? sql`(${products.name} ILIKE ${pattern} OR ${products.sku} ILIKE ${pattern} OR ${products.barcode} ILIKE ${pattern})`
      : undefined,
  ];
  const where = and(...filters);

  // Columnas calificadas a mano: dentro de la subconsulta Drizzle las pintaría
  // sin tabla y `product_id = id` se resolvería contra la propia subconsulta.
  const onlyPos = options.pointOfSaleId
    ? sql` AND l.point_of_sale_id = ${options.pointOfSaleId}`
    : sql``;
  const onHand = sql<number>`coalesce((
    SELECT sum(l.current_quantity) FROM inventory_lots l
    WHERE l.product_id = products.id AND l.status = 'active'${onlyPos}
  ), 0)::int`;

  const [items, [count]] = await Promise.all([
    tx
      .select({ product: products, onHand })
      .from(products)
      .where(where)
      .orderBy(sql`lower(${products.name})`, asc(products.id))
      .limit(limit)
      .offset(offset),
    tx
      .select({ total: sql<number>`count(*)::int` })
      .from(products)
      .where(where),
  ]);
  return {
    items: items.map((row) => ({ ...row.product, onHand: row.onHand })),
    total: count.total,
  };
}

// ---------- Entradas ----------

export interface ReceiveStockInput {
  productId: string;
  /** Sede que recibe la mercancía (obligatoria): cada sede tiene su inventario. */
  pointOfSaleId: string;
  quantity: number;
  /**
   * Costo unitario directo. Obligatorio (él o `lotCost`), salvo que se indique
   * `lotId`: entonces se usa el costo del lote.
   */
  unitCost?: number;
  /**
   * Lo pagado por toda la tanda. Alternativa a `unitCost`: el costo unitario se
   * calcula como (lotCost + additionalCosts) / quantity.
   */
  lotCost?: number;
  /** Envío, fletes y demás costos de la tanda (solo con `lotCost`; por defecto 0). */
  additionalCosts?: number;
  /** Suma a este lote existente (del mismo producto). No se combina con `lotCode`. */
  lotId?: string;
  /** Obligatorio si el producto maneja lotes; si falta, se reutiliza o se genera uno. */
  lotCode?: string;
  /** AAAA-MM-DD. Obligatorio si el producto maneja vencimiento. */
  expiresAt?: string | null;
  manufacturedAt?: string | null;
  attributes?: Record<string, unknown>;
  reference?: string;
  createdBy?: string;
  /** AAAA-MM-DD en que entró la mercancía; por defecto hoy, nunca futura. */
  entryDate?: string;
  /**
   * Códigos de barras de unidades físicas individuales (opcional). Un ingreso
   * puede llevar solo la cantidad; si trae códigos deben ser únicos en el
   * comercio y no más que `quantity`.
   */
  unitBarcodes?: string[];
  /** Solo la importación de archivos lo usa: marca el movimiento como importado. */
  origin?: MovementOrigin;
  /** Solo para pruebas: fecha de "hoy" (AAAA-MM-DD). */
  today?: string;
}

export interface ReceiveStockResult {
  lot: Lot;
  movement: StockMovement;
  /** true si se creó un lote nuevo; false si se sumó a uno existente. */
  lotCreated: boolean;
  /** Unidades etiquetadas creadas (vacío si el ingreso fue solo por cantidad). */
  units: LotUnit[];
}

export async function receiveStock(
  tx: Tx,
  tenantId: string,
  input: ReceiveStockInput,
): Promise<ReceiveStockResult> {
  const quantity = assertPositiveInt(input.quantity, 'quantity');
  const costs = lotCosts(input, quantity);
  const givenCost =
    costs?.unitCost ??
    (input.unitCost === undefined ? undefined : normalizeCost(input.unitCost));
  const today = input.today ?? todayIso();
  const expiresAt = input.expiresAt
    ? assertDate(input.expiresAt, 'expiresAt')
    : null;
  const manufacturedAt = input.manufacturedAt
    ? assertDate(input.manufacturedAt, 'manufacturedAt')
    : null;
  let lotCode = cleanText(input.lotCode);
  const entryDate = input.entryDate
    ? assertDate(input.entryDate, 'entryDate')
    : today;
  if (entryDate > today) {
    throw new InventoryError(
      'INVALID_INPUT',
      'La fecha de ingreso no puede ser futura',
    );
  }
  const unitCodes = normalizeUnitBarcodes(input.unitBarcodes, quantity);

  const pointOfSaleId = await assertPointOfSale(
    tx,
    tenantId,
    input.pointOfSaleId,
    true,
  );
  const product = await lockProduct(tx, tenantId, input.productId);
  if (!product.active) {
    throw new InventoryError('PRODUCT_INACTIVE', 'El producto está inactivo');
  }
  // Sin valor de venta no se puede comprobar el margen: primero se asigna.
  if (product.salePrice === null) {
    throw new InventoryError(
      'NO_SALE_PRICE',
      `El producto ${product.name} no tiene valor de venta: asígnalo antes de ingresar existencias`,
    );
  }

  // Lote elegido por id: se comporta como si se hubiera indicado su código.
  let chosen: Lot | undefined;
  if (input.lotId) {
    if (lotCode) {
      throw new InventoryError(
        'INVALID_INPUT',
        'Usa lotId o lotCode, no ambos',
      );
    }
    [chosen] = await tx
      .select()
      .from(inventoryLots)
      .where(
        and(
          eq(inventoryLots.tenantId, tenantId),
          eq(inventoryLots.productId, product.id),
          eq(inventoryLots.pointOfSaleId, pointOfSaleId),
          eq(inventoryLots.id, input.lotId),
        ),
      )
      .for('update');
    if (!chosen) {
      throw new InventoryError(
        'LOT_NOT_FOUND',
        'El lote no existe para este producto en este punto de venta',
      );
    }
    lotCode = chosen.lotCode;
  }
  if (givenCost === undefined && !chosen) {
    throw new InventoryError('INVALID_INPUT', 'unitCost es obligatorio');
  }
  const unitCost = givenCost ?? (chosen as Lot).unitCost;
  assertProfitMargin(product, unitCost);
  // Vencimiento efectivo: el indicado o, si se suma a un lote, el del lote.
  const effectiveExpiry = expiresAt ?? chosen?.expiresAt ?? null;
  if (product.tracksLots && !lotCode) {
    throw new InventoryError(
      'LOT_CODE_REQUIRED',
      'Este producto exige un código de lote',
    );
  }
  if (product.tracksExpiration && !effectiveExpiry) {
    throw new InventoryError(
      'EXPIRATION_REQUIRED',
      'Este producto exige fecha de vencimiento',
    );
  }
  if (expiresAt && manufacturedAt && expiresAt < manufacturedAt) {
    throw new InventoryError(
      'INVALID_INPUT',
      'El vencimiento no puede ser anterior a la fabricación',
    );
  }
  if (effectiveExpiry && effectiveExpiry < today) {
    throw new InventoryError(
      'LOT_EXPIRED',
      'No se puede recibir mercancía ya vencida',
    );
  }

  // 1. ¿Ya existe el lote?
  let existing: Lot | undefined;
  if (lotCode) {
    [existing] = await tx
      .select()
      .from(inventoryLots)
      .where(
        and(
          eq(inventoryLots.tenantId, tenantId),
          eq(inventoryLots.productId, product.id),
          eq(inventoryLots.pointOfSaleId, pointOfSaleId),
          eq(inventoryLots.lotCode, lotCode),
        ),
      )
      .for('update');
    if (existing) {
      if (existing.status === 'blocked') {
        throw new InventoryError('LOT_BLOCKED', 'El lote está bloqueado');
      }
      // Un mismo código no puede mezclar costos o vencimientos distintos.
      const sameCost = Number(existing.unitCost) === Number(unitCost);
      const sameExpiry =
        input.expiresAt === undefined || existing.expiresAt === expiresAt;
      const sameManufacture =
        input.manufacturedAt === undefined ||
        existing.manufacturedAt === manufacturedAt;
      if (!sameCost || !sameExpiry || !sameManufacture) {
        throw new InventoryError(
          'LOT_CONFLICT',
          `El lote ${lotCode} ya existe con otro costo o fecha; usa otro código de lote`,
        );
      }
    }
  } else {
    // Sin código: se reutiliza un lote activo de la misma tanda (mismo costo
    // y mismas fechas); si no hay, se crea uno nuevo.
    [existing] = await tx
      .select()
      .from(inventoryLots)
      .where(
        and(
          eq(inventoryLots.tenantId, tenantId),
          eq(inventoryLots.productId, product.id),
          eq(inventoryLots.pointOfSaleId, pointOfSaleId),
          eq(inventoryLots.status, 'active'),
          sql`${inventoryLots.unitCost} = ${unitCost}::numeric`,
          sql`${inventoryLots.expiresAt} IS NOT DISTINCT FROM ${expiresAt}::date`,
          sql`${inventoryLots.manufacturedAt} IS NOT DISTINCT FROM ${manufacturedAt}::date`,
        ),
      )
      .orderBy(asc(inventoryLots.createdAt), asc(inventoryLots.id))
      .limit(1)
      .for('update');
  }

  // 2. Sumar al existente o crear uno nuevo.
  let lot: Lot;
  let lotCreated = false;
  if (existing) {
    const updated = await applyDelta(tx, tenantId, existing.id, quantity, true);
    lot = updated as Lot;
  } else {
    lotCreated = true;
    [lot] = await tx
      .insert(inventoryLots)
      .values({
        tenantId,
        productId: product.id,
        pointOfSaleId,
        lotCode:
          lotCode ??
          (await generateLotCode(
            tx,
            tenantId,
            product.id,
            pointOfSaleId,
            today,
          )),
        initialQuantity: quantity,
        currentQuantity: quantity,
        unitCost,
        expiresAt,
        manufacturedAt,
        attributes: input.attributes ?? {},
      })
      .returning();
  }

  const movement = await recordMovement(tx, lot, {
    type: 'entry',
    delta: quantity,
    reference: input.reference,
    createdBy: input.createdBy,
    origin: input.origin,
    entryDate,
    ...(costs
      ? {
          costs: {
            lotCost: costs.lotCost,
            additionalCosts: costs.additionalCosts,
          },
        }
      : {}),
  });
  const units = await insertUnits(tx, lot, movement.id, unitCodes);
  return { lot, movement, lotCreated, units };
}

/**
 * Costo por tanda → costo unitario: (lotCost + additionalCosts) / quantity, con
 * 4 decimales como lo guarda el lote. Nulo si la entrada no usa `lotCost`.
 */
function lotCosts(
  input: Pick<ReceiveStockInput, 'unitCost' | 'lotCost' | 'additionalCosts'>,
  quantity: number,
): { lotCost: string; additionalCosts: string; unitCost: string } | null {
  if (input.lotCost === undefined) {
    if (input.additionalCosts !== undefined) {
      throw new InventoryError(
        'INVALID_INPUT',
        'additionalCosts solo se usa junto con lotCost',
      );
    }
    return null;
  }
  if (input.unitCost !== undefined) {
    throw new InventoryError(
      'INVALID_INPUT',
      'Usa unitCost o lotCost, no ambos',
    );
  }
  const lotCost = normalizeAmount(input.lotCost, 'lotCost');
  const additionalCosts = normalizeAmount(
    input.additionalCosts ?? 0,
    'additionalCosts',
  );
  // En centavos para no arrastrar errores de punto flotante en la suma.
  const totalCents =
    Math.round(Number(lotCost) * 100) +
    Math.round(Number(additionalCosts) * 100);
  const unitCost = normalizeCost(totalCents / 100 / quantity);
  return { lotCost, additionalCosts, unitCost };
}

/**
 * Debe quedar margen: el costo unitario tiene que ser menor que el valor de
 * venta (que ya se verificó que existe).
 */
function assertProfitMargin(product: Product, unitCost: string): void {
  if (Number(unitCost) >= Number(product.salePrice)) {
    throw new InventoryError(
      'NO_PROFIT_MARGIN',
      `El costo por unidad (${Number(unitCost)}) debe ser menor que el valor de venta (${Number(product.salePrice)}): no queda margen de ganancia`,
    );
  }
}

/** Limpia los códigos por unidad y valida lo que no necesita la base de datos. */
function normalizeUnitBarcodes(
  codes: string[] | undefined,
  quantity: number,
): string[] {
  if (!codes?.length) return [];
  const clean = codes.map((code) => cleanText(code));
  if (clean.some((code) => !code)) {
    throw new InventoryError(
      'INVALID_INPUT',
      'Los códigos por unidad no pueden estar vacíos',
    );
  }
  const list = clean as string[];
  const seen = new Set<string>();
  for (const code of list) {
    if (seen.has(code)) {
      throw new InventoryError(
        'DUPLICATE_UNIT_BARCODE',
        `El código ${code} está repetido en este ingreso`,
      );
    }
    seen.add(code);
  }
  if (list.length > quantity) {
    throw new InventoryError(
      'UNITS_EXCEED_QUANTITY',
      `Hay ${list.length} códigos por unidad y la cantidad es ${quantity}`,
    );
  }
  return list;
}

/** Crea las unidades etiquetadas del ingreso, en la misma transacción. */
async function insertUnits(
  tx: Tx,
  lot: Lot,
  movementId: string,
  codes: string[],
): Promise<LotUnit[]> {
  if (!codes.length) return [];
  const taken = await tx
    .select({ code: inventoryLotUnits.unitBarcode })
    .from(inventoryLotUnits)
    .where(
      and(
        eq(inventoryLotUnits.tenantId, lot.tenantId),
        inArray(inventoryLotUnits.unitBarcode, codes),
      ),
    );
  if (taken.length) {
    throw new InventoryError(
      'DUPLICATE_UNIT_BARCODE',
      `Ya existe una unidad con el código ${taken[0].code}`,
    );
  }
  try {
    return await tx
      .insert(inventoryLotUnits)
      .values(
        codes.map((unitBarcode) => ({
          tenantId: lot.tenantId,
          productId: lot.productId,
          pointOfSaleId: lot.pointOfSaleId,
          lotId: lot.id,
          unitBarcode,
          movementId,
        })),
      )
      .returning();
  } catch (error) {
    // Carrera: otra transacción creó el mismo código entre la consulta y el insert.
    if (violatedConstraint(error) === 'inventory_lot_units_barcode_uq') {
      throw new InventoryError(
        'DUPLICATE_UNIT_BARCODE',
        'Uno de los códigos por unidad ya existe',
      );
    }
    throw error;
  }
}

/** LOT-AAAAMMDD-001, 002… por producto y sede. Se llama con el producto bloqueado. */
async function generateLotCode(
  tx: Tx,
  tenantId: string,
  productId: string,
  pointOfSaleId: string,
  today: string,
): Promise<string> {
  const prefix = `LOT-${today.replaceAll('-', '')}-`;
  for (let n = 1; ; n++) {
    const code = `${prefix}${String(n).padStart(3, '0')}`;
    const [taken] = await tx
      .select({ id: inventoryLots.id })
      .from(inventoryLots)
      .where(
        and(
          eq(inventoryLots.tenantId, tenantId),
          eq(inventoryLots.productId, productId),
          eq(inventoryLots.pointOfSaleId, pointOfSaleId),
          eq(inventoryLots.lotCode, code),
        ),
      );
    if (!taken) return code;
  }
}

// ---------- Ajustes y salidas ----------

export interface AdjustStockInput {
  lotId: string;
  /** Con signo y distinto de 0. */
  delta: number;
  /** Obligatorio: conteo físico, merma, daño… */
  reason: string;
  reference?: string;
  createdBy?: string;
}

export async function adjustStock(
  tx: Tx,
  tenantId: string,
  input: AdjustStockInput,
): Promise<{ lot: Lot; movement: StockMovement }> {
  if (!Number.isSafeInteger(input.delta) || input.delta === 0) {
    throw new InventoryError(
      'INVALID_INPUT',
      'delta debe ser un entero distinto de 0',
    );
  }
  if (!cleanText(input.reason)) {
    throw new InventoryError('INVALID_INPUT', 'Un ajuste exige un motivo');
  }
  const current = await findLot(tx, tenantId, input.lotId);
  if (!current) throw new InventoryError('LOT_NOT_FOUND', 'El lote no existe');

  const lot = await applyDelta(tx, tenantId, current.id, input.delta, false);
  if (!lot) {
    throw new InventoryError(
      'INSUFFICIENT_STOCK',
      `El lote tiene ${current.currentQuantity} unidades; no se pueden restar ${-input.delta}`,
    );
  }
  const movement = await recordMovement(tx, lot, {
    type: 'adjustment',
    delta: input.delta,
    reason: input.reason,
    reference: input.reference,
    createdBy: input.createdBy,
  });
  return { lot, movement };
}

export interface IssueStockInput {
  productId: string;
  /** Sede de la que sale la mercancía: nunca se descuenta de otra sede. */
  pointOfSaleId: string;
  quantity: number;
  /** Para sacar de un lote concreto en vez de aplicar FEFO. */
  lotId?: string;
  reason?: string;
  reference?: string;
  createdBy?: string;
  /** Solo para pruebas. */
  today?: string;
}

/**
 * Salida de mercancía. Sin `lotId` aplica FEFO (vence primero, sale primero;
 * sin vencimiento al final, y por antigüedad) y puede repartirse entre varios
 * lotes. Es todo o nada: si no alcanza, no se descuenta nada.
 */
export async function issueStock(
  tx: Tx,
  tenantId: string,
  input: IssueStockInput,
): Promise<{ lots: Lot[]; movements: StockMovement[] }> {
  const quantity = assertPositiveInt(input.quantity, 'quantity');
  const today = input.today ?? todayIso();
  const pointOfSaleId = await assertPointOfSale(
    tx,
    tenantId,
    input.pointOfSaleId,
  );
  await lockProduct(tx, tenantId, input.productId);

  if (input.lotId) {
    const chosen = await findLot(tx, tenantId, input.lotId);
    if (
      !chosen ||
      chosen.productId !== input.productId ||
      chosen.pointOfSaleId !== pointOfSaleId
    ) {
      throw new InventoryError(
        'LOT_NOT_FOUND',
        'El lote no existe para este producto',
      );
    }
    if (chosen.status === 'blocked') {
      throw new InventoryError('LOT_BLOCKED', 'El lote está bloqueado');
    }
    if (chosen.expiresAt && chosen.expiresAt < today) {
      throw new InventoryError('LOT_EXPIRED', 'El lote está vencido');
    }
  }

  const candidates = await tx
    .select()
    .from(inventoryLots)
    .where(
      and(
        eq(inventoryLots.tenantId, tenantId),
        eq(inventoryLots.productId, input.productId),
        eq(inventoryLots.pointOfSaleId, pointOfSaleId),
        eq(inventoryLots.status, 'active'),
        sql`(${inventoryLots.expiresAt} IS NULL OR ${inventoryLots.expiresAt} >= ${today}::date)`,
        input.lotId ? eq(inventoryLots.id, input.lotId) : undefined,
      ),
    )
    .orderBy(
      sql`${inventoryLots.expiresAt} ASC NULLS LAST`,
      asc(inventoryLots.createdAt),
      asc(inventoryLots.id),
    )
    .for('update');

  const available = candidates.reduce((sum, l) => sum + l.currentQuantity, 0);
  if (available < quantity) {
    throw new InventoryError(
      'INSUFFICIENT_STOCK',
      `Stock disponible ${available}; se pidieron ${quantity}`,
    );
  }

  const lots: Lot[] = [];
  const movements: StockMovement[] = [];
  let remaining = quantity;
  for (const candidate of candidates) {
    if (remaining === 0) break;
    const take = Math.min(remaining, candidate.currentQuantity);
    const lot = (await applyDelta(
      tx,
      tenantId,
      candidate.id,
      -take,
      false,
    )) as Lot;
    movements.push(
      await recordMovement(tx, lot, {
        type: 'exit',
        delta: -take,
        reason: input.reason,
        reference: input.reference,
        createdBy: input.createdBy,
      }),
    );
    lots.push(lot);
    remaining -= take;
  }
  return { lots, movements };
}

// ---------- Lotes: edición y bloqueo ----------

export interface UpdateLotInput {
  expiresAt?: string | null;
  manufacturedAt?: string | null;
  attributes?: Record<string, unknown>;
}

/**
 * Corrige datos descriptivos del lote. Costo y cantidades NO se editan aquí:
 * el costo es parte de la identidad del lote y las cantidades solo cambian por movimientos.
 */
export async function updateLotDetails(
  tx: Tx,
  tenantId: string,
  lotId: string,
  input: UpdateLotInput,
): Promise<Lot> {
  const current = await findLot(tx, tenantId, lotId);
  if (!current) throw new InventoryError('LOT_NOT_FOUND', 'El lote no existe');
  const product = await lockProduct(tx, tenantId, current.productId);

  const expiresAt =
    input.expiresAt === undefined
      ? current.expiresAt
      : input.expiresAt && assertDate(input.expiresAt, 'expiresAt');
  const manufacturedAt =
    input.manufacturedAt === undefined
      ? current.manufacturedAt
      : input.manufacturedAt &&
        assertDate(input.manufacturedAt, 'manufacturedAt');

  if (product.tracksExpiration && !expiresAt) {
    throw new InventoryError(
      'EXPIRATION_REQUIRED',
      'Este producto exige fecha de vencimiento',
    );
  }
  if (expiresAt && manufacturedAt && expiresAt < manufacturedAt) {
    throw new InventoryError(
      'INVALID_INPUT',
      'El vencimiento no puede ser anterior a la fabricación',
    );
  }
  const [lot] = await tx
    .update(inventoryLots)
    .set({
      expiresAt: expiresAt || null,
      manufacturedAt: manufacturedAt || null,
      attributes: input.attributes ?? current.attributes,
      updatedAt: sql`now()`,
    })
    .where(
      and(eq(inventoryLots.tenantId, tenantId), eq(inventoryLots.id, lotId)),
    )
    .returning();
  return lot;
}

/** Bloquea (cuarentena/retiro) o desbloquea un lote. Un lote agotado no se bloquea. */
export async function setLotBlocked(
  tx: Tx,
  tenantId: string,
  lotId: string,
  blocked: boolean,
): Promise<Lot> {
  const current = await findLot(tx, tenantId, lotId);
  if (!current) throw new InventoryError('LOT_NOT_FOUND', 'El lote no existe');
  if (current.status === 'depleted') {
    throw new InventoryError('LOT_DEPLETED', 'El lote está agotado');
  }
  const [lot] = await tx
    .update(inventoryLots)
    .set({ status: blocked ? 'blocked' : 'active', updatedAt: sql`now()` })
    .where(
      and(eq(inventoryLots.tenantId, tenantId), eq(inventoryLots.id, lotId)),
    )
    .returning();
  return lot;
}

// ---------- Consultas ----------

export interface ProductStock {
  /** Suma de lotes activos (incluye los vencidos que aún no se retiran). */
  onHand: number;
  /** Parte de `onHand` ya vencida: no se puede vender. */
  expired: number;
  /** `onHand - expired`: lo que se puede vender hoy. */
  available: number;
  /** En lotes bloqueados; no cuenta en `onHand`. */
  blocked: number;
  activeLots: number;
}

export async function getProductStock(
  tx: Tx,
  tenantId: string,
  productId: string,
  today: string = todayIso(),
  /** Solo esa sede; sin él, todas las sedes del comercio. */
  pointOfSaleId?: string,
): Promise<ProductStock> {
  const [product] = await tx
    .select({ id: products.id })
    .from(products)
    .where(and(eq(products.tenantId, tenantId), eq(products.id, productId)));
  if (!product) {
    throw new InventoryError('PRODUCT_NOT_FOUND', 'El producto no existe');
  }
  if (pointOfSaleId) await assertPointOfSale(tx, tenantId, pointOfSaleId);
  const l = inventoryLots;
  const [row] = await tx
    .select({
      onHand: sql<number>`coalesce(sum(${l.currentQuantity}) FILTER (WHERE ${l.status} = 'active'), 0)::int`,
      expired: sql<number>`coalesce(sum(${l.currentQuantity}) FILTER (WHERE ${l.status} = 'active' AND ${l.expiresAt} < ${today}::date), 0)::int`,
      blocked: sql<number>`coalesce(sum(${l.currentQuantity}) FILTER (WHERE ${l.status} = 'blocked'), 0)::int`,
      activeLots: sql<number>`count(*) FILTER (WHERE ${l.status} = 'active')::int`,
    })
    .from(l)
    .where(
      and(
        eq(l.tenantId, tenantId),
        eq(l.productId, productId),
        pointOfSaleId ? eq(l.pointOfSaleId, pointOfSaleId) : undefined,
      ),
    );
  return { ...row, available: row.onHand - row.expired };
}

/** Lote con la fecha de ingreso de su primera entrada. */
export type LotWithEntry = Lot & {
  /** Fecha de ingreso (la que se indicó al registrar) de la primera entrada. */
  entryDate: string | null;
};

/** Lotes de un producto en orden FEFO; por defecto sin los agotados. */
export async function listLots(
  tx: Tx,
  tenantId: string,
  productId: string,
  options: { includeDepleted?: boolean; pointOfSaleId?: string } = {},
): Promise<LotWithEntry[]> {
  return tx
    .select({
      ...getTableColumns(inventoryLots),
      // Nombres explícitos: dentro de la subconsulta, drizzle escribe las
      // columnas sin su tabla y «id» se resolvería contra stock_movements.
      entryDate: sql<string | null>`(
        SELECT min(m.entry_date)::text
        FROM stock_movements m
        WHERE m.lot_id = inventory_lots.id AND m.type = 'entry'
      )`,
    })
    .from(inventoryLots)
    .where(
      and(
        eq(inventoryLots.tenantId, tenantId),
        eq(inventoryLots.productId, productId),
        options.pointOfSaleId
          ? eq(inventoryLots.pointOfSaleId, options.pointOfSaleId)
          : undefined,
        options.includeDepleted
          ? undefined
          : sql`${inventoryLots.status} <> 'depleted'`,
      ),
    )
    .orderBy(
      sql`${inventoryLots.expiresAt} ASC NULLS LAST`,
      asc(inventoryLots.createdAt),
      asc(inventoryLots.id),
    );
}

export async function listMovements(
  tx: Tx,
  tenantId: string,
  filter: { productId?: string; lotId?: string; pointOfSaleId?: string },
): Promise<StockMovement[]> {
  return tx
    .select()
    .from(stockMovements)
    .where(
      and(
        eq(stockMovements.tenantId, tenantId),
        filter.productId
          ? eq(stockMovements.productId, filter.productId)
          : undefined,
        filter.lotId ? eq(stockMovements.lotId, filter.lotId) : undefined,
        filter.pointOfSaleId
          ? eq(stockMovements.pointOfSaleId, filter.pointOfSaleId)
          : undefined,
      ),
    )
    .orderBy(asc(stockMovements.createdAt), asc(stockMovements.id));
}

/** Unidades etiquetadas de un lote (vacío si solo se ingresó por cantidad). */
export async function listLotUnits(
  tx: Tx,
  tenantId: string,
  lotId: string,
): Promise<LotUnit[]> {
  return tx
    .select()
    .from(inventoryLotUnits)
    .where(
      and(
        eq(inventoryLotUnits.tenantId, tenantId),
        eq(inventoryLotUnits.lotId, lotId),
      ),
    )
    .orderBy(
      asc(inventoryLotUnits.createdAt),
      asc(inventoryLotUnits.unitBarcode),
    );
}

// ---------- Imagen del producto ----------

/**
 * Cambia la referencia a la imagen (`null` = quitarla) y devuelve la anterior,
 * para que quien llama borre sus archivos una vez confirmada la transacción.
 * Los archivos viven fuera de la base; aquí solo se guarda su ruta.
 */
export async function setProductImagePath(
  tx: Tx,
  tenantId: string,
  productId: string,
  imagePath: string | null,
): Promise<{ product: Product; previous: string | null }> {
  const current = await lockProduct(tx, tenantId, productId);
  const [product] = await tx
    .update(products)
    .set({ imagePath, updatedAt: sql`now()` })
    .where(and(eq(products.tenantId, tenantId), eq(products.id, productId)))
    .returning();
  return { product, previous: current.imagePath };
}
