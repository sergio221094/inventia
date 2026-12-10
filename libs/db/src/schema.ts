import { sql } from 'drizzle-orm';
import {
  pgTable,
  pgEnum,
  uuid,
  text,
  boolean,
  integer,
  timestamp,
  index,
  unique,
  primaryKey,
  foreignKey,
  check,
  uniqueIndex,
  numeric,
  date,
  jsonb,
} from 'drizzle-orm/pg-core';

// ---------- Tipos enumerados ----------

export const userRole = pgEnum('user_role', [
  'platform_admin', // administrador global de Inventia (tú)
  'tenant_admin', // administrador de un comercio
  'seller', // vendedor
]);

export const tenantStatus = pgEnum('tenant_status', ['active', 'suspended']);

// 'depleted' lo fija el sistema cuando current_quantity llega a 0;
// 'blocked' (cuarentena, retiro) solo se fija a mano.
export const lotStatus = pgEnum('lot_status', [
  'active',
  'depleted',
  'blocked',
]);

// Origen del movimiento: captura directa (API) o importación de un archivo.
export const stockMovementSource = pgEnum('stock_movement_source', [
  'manual',
  'import',
]);

// Estado de una unidad física etiquetada con su propio código de barras.
export const lotUnitStatus = pgEnum('lot_unit_status', [
  'in_stock', // en el inventario de la sede
  'sold', // ya salió
  'damaged', // dada de baja
]);

export const stockMovementType = pgEnum('stock_movement_type', [
  'entry', // entrada de mercancía (cantidad positiva)
  'exit', // salida: venta, merma, traslado (cantidad negativa)
  'adjustment', // corrección de inventario (con signo, exige motivo)
]);

// ---------- Columnas comunes ----------

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
};

// ---------- Comercios ----------

export const tenants = pgTable('tenants', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  taxId: text('tax_id'), // NIT o cédula, opcional
  status: tenantStatus('status').notNull().default('active'),
  ...timestamps,
});

// ---------- Puntos de venta ----------

export const pointsOfSale = pgTable(
  'points_of_sale',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    name: text('name').notNull(),
    address: text('address'),
    active: boolean('active').notNull().default(true),
    ...timestamps,
  },
  (t) => [
    index('points_of_sale_tenant_idx').on(t.tenantId),
    // Permite que otras tablas exijan "este punto de venta es de este mismo comercio".
    unique('points_of_sale_tenant_id_id_uq').on(t.tenantId, t.id),
    unique('points_of_sale_tenant_name_uq').on(t.tenantId, t.name),
  ],
);

// ---------- Usuarios ----------

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // Nulo solo para el administrador global; los demás pertenecen a un único comercio.
    tenantId: uuid('tenant_id').references(() => tenants.id),
    username: text('username').notNull(), // se guarda siempre en minúsculas
    fullName: text('full_name').notNull(),
    // Teléfono de contacto, normalizado: 7 a 15 dígitos con «+» opcional. Nulo
    // solo en usuarios creados antes del campo; la API lo exige al crear.
    phone: text('phone'),
    passwordHash: text('password_hash').notNull(), // Argon2id
    role: userRole('role').notNull(),
    active: boolean('active').notNull().default(true),
    failedAttempts: integer('failed_attempts').notNull().default(0),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    // Configuración de sesión personalizada. Nulos: usa la general.
    idleLogout: boolean('idle_logout'),
    idleMinutes: integer('idle_minutes'),
    ...timestamps,
  },
  (t) => [
    unique('users_username_uq').on(t.username),
    index('users_tenant_idx').on(t.tenantId),
    unique('users_tenant_id_id_uq').on(t.tenantId, t.id),
    // El administrador global no tiene comercio; todos los demás sí.
    check(
      'users_role_tenant_ck',
      sql`(${t.role} = 'platform_admin') = (${t.tenantId} IS NULL)`,
    ),
    check('users_username_lower_ck', sql`${t.username} = lower(${t.username})`),
    check(
      'users_phone_ck',
      sql`${t.phone} IS NULL OR ${t.phone} ~ '^[+]?[0-9]{7,15}$'`,
    ),
    check(
      'users_idle_settings_ck',
      sql`(${t.idleLogout} IS NULL) = (${t.idleMinutes} IS NULL) AND ${t.idleMinutes} BETWEEN 1 AND 120`,
    ),
  ],
);

// ---------- Asignación de usuarios a puntos de venta ----------

export const userPointsOfSale = pgTable(
  'user_points_of_sale',
  {
    tenantId: uuid('tenant_id').notNull(),
    userId: uuid('user_id').notNull(),
    pointOfSaleId: uuid('point_of_sale_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.pointOfSaleId] }),
    // Las dos llaves compuestas impiden asignar un vendedor del comercio A
    // a un punto de venta del comercio B, aunque la API tenga un error.
    foreignKey({
      name: 'upos_user_fk',
      columns: [t.tenantId, t.userId],
      foreignColumns: [users.tenantId, users.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'upos_point_of_sale_fk',
      columns: [t.tenantId, t.pointOfSaleId],
      foreignColumns: [pointsOfSale.tenantId, pointsOfSale.id],
    }).onDelete('cascade'),
    index('upos_tenant_idx').on(t.tenantId),
  ],
);

// ---------- Sesiones (tokens de renovación) ----------

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // Nulo solo para sesiones del administrador global.
    tenantId: uuid('tenant_id').references(() => tenants.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique('refresh_tokens_token_hash_uq').on(t.tokenHash),
    index('refresh_tokens_user_idx').on(t.userId),
  ],
);

// ---------- PIN personal de acceso (app móvil) ----------

// Lo configura cada usuario en su teléfono.
export const userDevicePins = pgTable(
  'user_device_pins',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // Nulo solo para el administrador global.
    tenantId: uuid('tenant_id').references(() => tenants.id, {
      onDelete: 'cascade',
    }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    // SHA-256 del token que guarda el teléfono.
    tokenHash: text('token_hash').notNull(),
    pinHash: text('pin_hash').notNull(), // Argon2id
    failedAttempts: integer('failed_attempts').notNull().default(0),
    ...timestamps,
  },
  (t) => [
    unique('user_device_pins_token_hash_uq').on(t.tokenHash),
    index('user_device_pins_user_idx').on(t.userId),
  ],
);

// ---------- Configuración de sesión ----------

export const sessionSettings = pgTable(
  'session_settings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // Nulo para la configuración de los administradores globales.
    tenantId: uuid('tenant_id').references(() => tenants.id, {
      onDelete: 'cascade',
    }),
    idleLogout: boolean('idle_logout').notNull().default(true),
    idleMinutes: integer('idle_minutes').notNull().default(3),
    ...timestamps,
  },
  (t) => [
    // Una sola fila por comercio, y una sola sin comercio.
    unique('session_settings_tenant_uq').on(t.tenantId).nullsNotDistinct(),
    check(
      'session_settings_idle_minutes_ck',
      sql`${t.idleMinutes} BETWEEN 1 AND 120`,
    ),
  ],
);

// ---------- Inventario por lotes ----------
//
// Producto = catálogo. Lote = existencias de una tanda con su costo y vencimiento.
// Movimiento = bitácora inmutable. El stock de un producto NO se guarda: se
// calcula sumando current_quantity de sus lotes activos.

export const products = pgTable(
  'products',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    sku: text('sku').notNull(),
    barcode: text('barcode'),
    name: text('name').notNull(),
    description: text('description'),
    unit: text('unit').notNull().default('unit'),
    // Si es true, cada entrada debe indicar lote y el lote debe traer fecha de vencimiento.
    tracksExpiration: boolean('tracks_expiration').notNull().default(false),
    // Si es true, cada entrada debe traer un código de lote explícito.
    tracksLots: boolean('tracks_lots').notNull().default(false),
    // Características base del producto (marca, color, talla…).
    attributes: jsonb('attributes')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    active: boolean('active').notNull().default(true),
    // Valor de venta vigente (el mismo en todas las sedes). Nulo solo en productos
    // creados antes de existir el campo; la API lo exige al crear. Se cambia
    // únicamente con changeProductPrice, que deja rastro en product_price_history.
    salePrice: numeric('sale_price', { precision: 14, scale: 2 }),
    // Referencia a la imagen (512 px) en el almacenamiento de archivos; la
    // miniatura (128 px) es la misma ruta con «-thumb». Nulo = sin imagen. El
    // nombre es aleatorio y cambia con cada imagen: no se adivina y se puede
    // guardar en caché sin caducidad. Los archivos no viven en la base.
    imagePath: text('image_path'),
    ...timestamps,
  },
  (t) => [
    unique('products_tenant_sku_uq').on(t.tenantId, t.sku),
    // Un código de barras identifica un solo producto dentro del comercio.
    uniqueIndex('products_tenant_barcode_uq')
      .on(t.tenantId, t.barcode)
      .where(sql`${t.barcode} IS NOT NULL`),
    // Objetivo de las llaves compuestas de lotes y movimientos.
    unique('products_tenant_id_id_uq').on(t.tenantId, t.id),
    check(
      'products_sku_ck',
      sql`${t.sku} = btrim(${t.sku}) AND ${t.sku} <> ''`,
    ),
    check(
      'products_barcode_ck',
      sql`${t.barcode} IS NULL OR (${t.barcode} = btrim(${t.barcode}) AND ${t.barcode} <> '')`,
    ),
    check('products_name_ck', sql`btrim(${t.name}) <> ''`),
    check(
      'products_attributes_ck',
      sql`jsonb_typeof(${t.attributes}) = 'object'`,
    ),
    check(
      'products_sale_price_ck',
      sql`${t.salePrice} IS NULL OR ${t.salePrice} > 0`,
    ),
    // products/<comercio>/<producto>/<nombre aleatorio>.webp|jpg
    check(
      'products_image_path_ck',
      sql`${t.imagePath} IS NULL OR ${t.imagePath} ~ '^products/[0-9a-f-]{36}/[0-9a-f-]{36}/[A-Za-z0-9_-]{16,64}[.](webp|jpg)$'`,
    ),
  ],
);

// Bitácora inmutable de valores de venta: una fila por cada valor que ha tenido
// el producto (incluido el inicial). El vigente es el de products.sale_price.
export const productPriceHistory = pgTable(
  'product_price_history',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull(),
    productId: uuid('product_id').notNull(),
    salePrice: numeric('sale_price', { precision: 14, scale: 2 }).notNull(),
    // Valor que reemplazó; nulo en el primero.
    previousPrice: numeric('previous_price', { precision: 14, scale: 2 }),
    reason: text('reason'),
    changedBy: uuid('changed_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'product_price_history_product_fk',
      columns: [t.tenantId, t.productId],
      foreignColumns: [products.tenantId, products.id],
    }),
    index('product_price_history_product_idx').on(t.productId, t.createdAt),
    check('product_price_history_price_ck', sql`${t.salePrice} > 0`),
  ],
);

export const inventoryLots = pgTable(
  'inventory_lots',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull(),
    productId: uuid('product_id').notNull(),
    // Cada punto de venta tiene su propio inventario: el lote vive en uno solo.
    pointOfSaleId: uuid('point_of_sale_id').notNull(),
    lotCode: text('lot_code').notNull(),
    // Total recibido en el lote (crece con cada entrada al mismo lote).
    initialQuantity: integer('initial_quantity').notNull(),
    // Existencias actuales. Solo cambian junto con un movimiento (misma transacción).
    currentQuantity: integer('current_quantity').notNull(),
    // Costo unitario propio del lote; no cambia después de crearlo.
    unitCost: numeric('unit_cost', { precision: 14, scale: 4 }).notNull(),
    manufacturedAt: date('manufactured_at', { mode: 'string' }),
    expiresAt: date('expires_at', { mode: 'string' }),
    status: lotStatus('status').notNull().default('active'),
    // Características adicionales de este lote (proveedor, factura…).
    attributes: jsonb('attributes')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: 'inventory_lots_product_fk',
      columns: [t.tenantId, t.productId],
      foreignColumns: [products.tenantId, products.id],
    }),
    foreignKey({
      name: 'inventory_lots_pos_fk',
      columns: [t.tenantId, t.pointOfSaleId],
      foreignColumns: [pointsOfSale.tenantId, pointsOfSale.id],
    }),
    // El mismo código de lote puede existir en sedes distintas.
    unique('inventory_lots_product_code_uq').on(
      t.tenantId,
      t.productId,
      t.pointOfSaleId,
      t.lotCode,
    ),
    // Objetivo de la llave compuesta de movimientos (lote ↔ producto ↔ sede ↔ comercio).
    unique('inventory_lots_tenant_product_id_uq').on(
      t.tenantId,
      t.productId,
      t.pointOfSaleId,
      t.id,
    ),
    index('inventory_lots_product_idx').on(t.productId, t.status),
    index('inventory_lots_pos_idx').on(t.pointOfSaleId, t.productId),
    index('inventory_lots_lot_code_idx').on(t.tenantId, t.lotCode),
    // Orden de salida FEFO: primero vence, primero sale.
    index('inventory_lots_fefo_idx')
      .on(t.productId, t.expiresAt, t.createdAt)
      .where(sql`${t.status} = 'active'`),
    check('inventory_lots_code_ck', sql`btrim(${t.lotCode}) <> ''`),
    check('inventory_lots_initial_qty_ck', sql`${t.initialQuantity} > 0`),
    check('inventory_lots_current_qty_ck', sql`${t.currentQuantity} >= 0`),
    check('inventory_lots_cost_ck', sql`${t.unitCost} >= 0`),
    check(
      'inventory_lots_dates_ck',
      sql`${t.manufacturedAt} IS NULL OR ${t.expiresAt} IS NULL OR ${t.expiresAt} >= ${t.manufacturedAt}`,
    ),
    // Un lote agotado tiene 0 unidades y viceversa.
    check(
      'inventory_lots_depleted_ck',
      sql`(${t.currentQuantity} = 0) = (${t.status} = 'depleted')`,
    ),
    check(
      'inventory_lots_attributes_ck',
      sql`jsonb_typeof(${t.attributes}) = 'object'`,
    ),
  ],
);

// Una fila por archivo importado (Excel/CSV). Sirve de auditoría y para no
// importar dos veces el mismo archivo.
export const stockImports = pgTable(
  'stock_imports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    // Sede a la que ingresó la mercancía del archivo.
    pointOfSaleId: uuid('point_of_sale_id').notNull(),
    fileName: text('file_name').notNull(),
    // SHA-256 del archivo, en hexadecimal.
    fileHash: text('file_hash').notNull(),
    format: text('format').notNull(),
    // strict: todo o nada. skip_invalid: se importan solo las filas válidas.
    mode: text('mode').notNull(),
    reference: text('reference'),
    totalRows: integer('total_rows').notNull().default(0),
    importedRows: integer('imported_rows').notNull().default(0),
    skippedRows: integer('skipped_rows').notNull().default(0),
    totalQuantity: integer('total_quantity').notNull().default(0),
    lotsCreated: integer('lots_created').notNull().default(0),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    // Objetivo de la llave compuesta de los movimientos importados.
    unique('stock_imports_tenant_id_id_uq').on(t.tenantId, t.id),
    foreignKey({
      name: 'stock_imports_pos_fk',
      columns: [t.tenantId, t.pointOfSaleId],
      foreignColumns: [pointsOfSale.tenantId, pointsOfSale.id],
    }),
    index('stock_imports_tenant_hash_idx').on(t.tenantId, t.fileHash),
    check('stock_imports_format_ck', sql`${t.format} IN ('xlsx', 'csv')`),
    check(
      'stock_imports_mode_ck',
      sql`${t.mode} IN ('strict', 'skip_invalid')`,
    ),
    check(
      'stock_imports_counts_ck',
      sql`${t.totalRows} >= 0 AND ${t.importedRows} >= 0 AND ${t.skippedRows} >= 0 AND ${t.totalQuantity} >= 0 AND ${t.lotsCreated} >= 0`,
    ),
  ],
);

export const stockMovements = pgTable(
  'stock_movements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull(),
    productId: uuid('product_id').notNull(),
    pointOfSaleId: uuid('point_of_sale_id').notNull(),
    lotId: uuid('lot_id').notNull(),
    type: stockMovementType('type').notNull(),
    // Con signo: positivo suma al lote, negativo resta.
    quantityDelta: integer('quantity_delta').notNull(),
    // Saldo del lote justo después del movimiento (auditoría).
    quantityAfter: integer('quantity_after').notNull(),
    // Costo unitario del lote al momento del movimiento.
    unitCost: numeric('unit_cost', { precision: 14, scale: 4 }).notNull(),
    // Desglose del costo de una entrada tal como lo digitó el usuario: lo pagado
    // por la tanda y los costos adicionales (envío, fletes…). unit_cost es
    // (lot_cost + additional_costs) / cantidad. Nulos si la entrada indicó
    // directamente el costo unitario (importaciones, clientes anteriores).
    lotCost: numeric('lot_cost', { precision: 14, scale: 2 }),
    additionalCosts: numeric('additional_costs', { precision: 14, scale: 2 }),
    reason: text('reason'),
    reference: text('reference'), // factura, orden, venta…
    // Día en que la mercancía entró (o se movió) físicamente; puede ser anterior
    // a la captura, nunca futuro (lo valida el servicio).
    entryDate: date('entry_date', { mode: 'string' })
      .notNull()
      .default(sql`CURRENT_DATE`),
    createdBy: uuid('created_by').references(() => users.id),
    source: stockMovementSource('source').notNull().default('manual'),
    // Solo para source = 'import': archivo y fila de origen.
    importId: uuid('import_id'),
    importRow: integer('import_row'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'stock_movements_import_fk',
      columns: [t.tenantId, t.importId],
      foreignColumns: [stockImports.tenantId, stockImports.id],
    }),
    index('stock_movements_import_idx').on(t.importId),
    check(
      'stock_movements_source_ck',
      sql`(${t.source} = 'import') = (${t.importId} IS NOT NULL) AND (${t.importRow} IS NULL OR ${t.source} = 'import')`,
    ),
    // Una sola llave compuesta garantiza que lote, producto y sede sean del mismo comercio.
    foreignKey({
      name: 'stock_movements_lot_fk',
      columns: [t.tenantId, t.productId, t.pointOfSaleId, t.lotId],
      foreignColumns: [
        inventoryLots.tenantId,
        inventoryLots.productId,
        inventoryLots.pointOfSaleId,
        inventoryLots.id,
      ],
    }),
    index('stock_movements_pos_idx').on(t.pointOfSaleId, t.createdAt),
    index('stock_movements_product_idx').on(t.productId, t.createdAt),
    index('stock_movements_lot_idx').on(t.lotId, t.createdAt),
    index('stock_movements_tenant_idx').on(t.tenantId),
    check(
      'stock_movements_delta_ck',
      sql`(${t.type} = 'entry' AND ${t.quantityDelta} > 0)
        OR (${t.type} = 'exit' AND ${t.quantityDelta} < 0)
        OR (${t.type} = 'adjustment' AND ${t.quantityDelta} <> 0)`,
    ),
    check('stock_movements_after_ck', sql`${t.quantityAfter} >= 0`),
    check('stock_movements_cost_ck', sql`${t.unitCost} >= 0`),
    check(
      'stock_movements_lot_cost_ck',
      sql`(${t.lotCost} IS NULL AND ${t.additionalCosts} IS NULL)
        OR (${t.type} = 'entry' AND ${t.lotCost} >= 0 AND ${t.additionalCosts} >= 0)`,
    ),
    check(
      'stock_movements_adjustment_reason_ck',
      sql`${t.type} <> 'adjustment' OR btrim(coalesce(${t.reason}, '')) <> ''`,
    ),
  ],
);

// Unidades físicas etiquetadas de un lote. Es opcional: un ingreso puede
// registrar solo la cantidad del lote y no crear ninguna fila aquí. Si se
// capturan códigos por unidad, cada código es único en el comercio.
export const inventoryLotUnits = pgTable(
  'inventory_lot_units',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull(),
    productId: uuid('product_id').notNull(),
    pointOfSaleId: uuid('point_of_sale_id').notNull(),
    lotId: uuid('lot_id').notNull(),
    unitBarcode: text('unit_barcode').notNull(),
    status: lotUnitStatus('status').notNull().default('in_stock'),
    // Movimiento de entrada con el que llegó la unidad.
    movementId: uuid('movement_id')
      .notNull()
      .references(() => stockMovements.id),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: 'inventory_lot_units_lot_fk',
      columns: [t.tenantId, t.productId, t.pointOfSaleId, t.lotId],
      foreignColumns: [
        inventoryLots.tenantId,
        inventoryLots.productId,
        inventoryLots.pointOfSaleId,
        inventoryLots.id,
      ],
    }),
    unique('inventory_lot_units_barcode_uq').on(t.tenantId, t.unitBarcode),
    index('inventory_lot_units_lot_idx').on(t.lotId, t.status),
    index('inventory_lot_units_pos_idx').on(t.pointOfSaleId, t.productId),
    check(
      'inventory_lot_units_barcode_ck',
      sql`${t.unitBarcode} = btrim(${t.unitBarcode}) AND ${t.unitBarcode} <> ''`,
    ),
  ],
);
