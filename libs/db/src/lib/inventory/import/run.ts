import { and, eq, inArray, or, sql, type SQL } from 'drizzle-orm';
import { products, stockImports } from '../../../schema';
import type { Tx } from '../../database';
import { InventoryError } from '../errors';
import {
  assertPointOfSale,
  lockProducts,
  receiveStock,
  type Product,
} from '../inventory';
import type { ImportColumn, RowIssue } from './columns';
import type { ImportFormat, ParsedImport, ParsedImportRow } from './parse';

export type ImportMode = 'strict' | 'skip_invalid';

export interface ImportRowReport {
  /** Número de fila en el archivo. */
  row: number;
  status: 'valid' | 'error';
  sku?: string;
  barcode?: string;
  quantity?: number;
  product?: { id: string; sku: string; name: string };
  /** Qué hace (o hizo) la fila: abre un lote o suma a uno existente. */
  action?: 'lot_created' | 'lot_updated';
  lotCode?: string;
  errors: RowIssue[];
}

export interface ImportSummary {
  totalRows: number;
  validRows: number;
  invalidRows: number;
  /** Unidades de las filas válidas. */
  totalQuantity: number;
  lotsCreated: number;
  /** Lotes ya existentes que reciben unidades. */
  lotsUpdated: number;
  productsAffected: number;
}

export interface RunImportOptions {
  fileName: string;
  fileHash: string;
  format: ImportFormat;
  mode: ImportMode;
  /** Sede que recibe todas las filas del archivo. */
  pointOfSaleId: string;
  actorId?: string;
  /** Referencia por defecto de los movimientos (cada fila puede traer la suya). */
  reference?: string;
  /** Solo para pruebas: fecha de "hoy" (AAAA-MM-DD). */
  today?: string;
}

export interface RunImportResult {
  importId: string;
  rows: ImportRowReport[];
  summary: ImportSummary;
}

/** Columna del archivo a la que se atribuye cada error de inventario. */
const FIELD_OF_CODE: Partial<Record<InventoryError['code'], ImportColumn>> = {
  PRODUCT_NOT_FOUND: 'sku',
  PRODUCT_INACTIVE: 'sku',
  LOT_CODE_REQUIRED: 'lot_code',
  LOT_CONFLICT: 'lot_code',
  LOT_BLOCKED: 'lot_code',
  LOT_NOT_FOUND: 'lot_code',
  EXPIRATION_REQUIRED: 'expiration_date',
  LOT_EXPIRED: 'expiration_date',
  NO_PROFIT_MARGIN: 'unit_cost',
  NO_SALE_PRICE: 'sku',
};

const productView = ({ id, sku, name }: Product) => ({ id, sku, name });

/** Producto al que apunta la fila, o el problema si no se puede determinar. */
function resolveProduct(
  row: ParsedImportRow,
  lookup: Awaited<ReturnType<typeof loadProducts>>,
): Product | RowIssue {
  const bySku = row.sku ? lookup.bySku.get(row.sku) : undefined;
  const byBarcode = row.barcode ? lookup.byBarcode.get(row.barcode) : undefined;
  if (row.sku && !bySku) {
    return {
      field: 'sku',
      code: 'PRODUCT_NOT_FOUND',
      message: `No existe un producto con el SKU ${row.sku}.`,
    };
  }
  if (row.barcode && !byBarcode) {
    return row.sku
      ? {
          field: 'barcode',
          code: 'PRODUCT_MISMATCH',
          message: `El código de barras ${row.barcode} no corresponde al producto ${row.sku}.`,
        }
      : {
          field: 'barcode',
          code: 'PRODUCT_NOT_FOUND',
          message: `No existe un producto con el código de barras ${row.barcode}.`,
        };
  }
  if (bySku && byBarcode && bySku.id !== byBarcode.id) {
    return {
      field: 'barcode',
      code: 'PRODUCT_MISMATCH',
      message: `El SKU ${row.sku} y el código de barras ${row.barcode} pertenecen a productos distintos.`,
    };
  }
  return (bySku ?? byBarcode) as Product;
}

async function loadProducts(tx: Tx, tenantId: string, rows: ParsedImportRow[]) {
  const skus = [...new Set(rows.flatMap((r) => (r.sku ? [r.sku] : [])))];
  const barcodes = [
    ...new Set(rows.flatMap((r) => (r.barcode ? [r.barcode] : []))),
  ];
  const either: SQL[] = [
    ...(skus.length ? [inArray(products.sku, skus)] : []),
    ...(barcodes.length ? [inArray(products.barcode, barcodes)] : []),
  ];
  const found = either.length
    ? await tx
        .select()
        .from(products)
        .where(and(eq(products.tenantId, tenantId), or(...either)))
    : [];
  return {
    bySku: new Map(found.map((p) => [p.sku, p])),
    byBarcode: new Map(
      found.flatMap((p) => (p.barcode ? [[p.barcode, p] as const] : [])),
    ),
  };
}

/**
 * Aplica las filas de un archivo ya leído, una por una, con la misma regla que
 * `receiveStock` (lo que valida la vista previa es exactamente lo que se
 * ejecuta). Cada fila corre en su propio SAVEPOINT: si falla, solo se revierte
 * esa fila y el resto continúa, de modo que el reporte trae TODOS los errores.
 *
 * No hace commit ni rollback: el llamador decide, según el modo, si confirma la
 * transacción (importar) o la descarta (vista previa, o modo estricto con errores).
 */
export async function runStockImport(
  tx: Tx,
  tenantId: string,
  parsed: ParsedImport,
  options: RunImportOptions,
): Promise<RunImportResult> {
  const pointOfSaleId = await assertPointOfSale(
    tx,
    tenantId,
    options.pointOfSaleId,
    true,
  );
  // El registro de la importación existe antes que sus movimientos (llave foránea).
  const [importRow] = await tx
    .insert(stockImports)
    .values({
      tenantId,
      pointOfSaleId,
      fileName: options.fileName,
      fileHash: options.fileHash,
      format: options.format,
      mode: options.mode,
      reference: options.reference ?? null,
      createdBy: options.actorId ?? null,
    })
    .returning({ id: stockImports.id });

  const lookup = await loadProducts(tx, tenantId, parsed.rows);
  const resolution = new Map<number, Product | RowIssue>();
  for (const row of parsed.rows) {
    if (row.errors.length) continue;
    resolution.set(row.row, resolveProduct(row, lookup));
  }

  // Bloqueo en orden de id: dos importaciones simultáneas no se esperan en cruz.
  const toLock = [...resolution.values()].flatMap((r) =>
    'id' in r ? [r.id] : [],
  );
  await lockProducts(tx, tenantId, [...new Set(toLock)]);

  const reports: ImportRowReport[] = [];
  const createdLots = new Set<string>();
  const touchedLots = new Set<string>();
  const affectedProducts = new Set<string>();
  let totalQuantity = 0;

  for (const row of parsed.rows) {
    const base = {
      row: row.row,
      sku: row.sku,
      barcode: row.barcode,
      quantity: row.quantity,
    };
    const resolved = resolution.get(row.row);
    if (row.errors.length || !resolved || !('id' in resolved)) {
      reports.push({
        ...base,
        status: 'error',
        errors: row.errors.length ? row.errors : [resolved as RowIssue],
      });
      continue;
    }

    try {
      const result = await tx.transaction((savepoint) =>
        receiveStock(savepoint, tenantId, {
          productId: resolved.id,
          pointOfSaleId,
          quantity: row.quantity as number,
          unitCost: row.unitCost,
          lotCode: row.lotCode,
          expiresAt: row.expirationDate,
          manufacturedAt: row.manufacturedDate,
          attributes: row.extraAttributes,
          reference: row.reference ?? options.reference,
          createdBy: options.actorId,
          origin: { importId: importRow.id, importRow: row.row },
          today: options.today,
        }),
      );
      if (result.lotCreated) createdLots.add(result.lot.id);
      touchedLots.add(result.lot.id);
      affectedProducts.add(resolved.id);
      totalQuantity += row.quantity as number;
      reports.push({
        ...base,
        status: 'valid',
        product: productView(resolved),
        action: result.lotCreated ? 'lot_created' : 'lot_updated',
        lotCode: result.lot.lotCode,
        errors: [],
      });
    } catch (error) {
      if (!(error instanceof InventoryError)) throw error;
      reports.push({
        ...base,
        status: 'error',
        product: productView(resolved),
        errors: [
          {
            field: FIELD_OF_CODE[error.code],
            code: error.code,
            message: error.message,
          },
        ],
      });
    }
  }

  const validRows = reports.filter((r) => r.status === 'valid').length;
  const summary: ImportSummary = {
    totalRows: reports.length,
    validRows,
    invalidRows: reports.length - validRows,
    totalQuantity,
    lotsCreated: createdLots.size,
    lotsUpdated: [...touchedLots].filter((id) => !createdLots.has(id)).length,
    productsAffected: affectedProducts.size,
  };
  await tx
    .update(stockImports)
    .set({
      totalRows: summary.totalRows,
      importedRows: summary.validRows,
      skippedRows: summary.invalidRows,
      totalQuantity: summary.totalQuantity,
      lotsCreated: summary.lotsCreated,
    })
    .where(eq(stockImports.id, importRow.id));
  return { importId: importRow.id, rows: reports, summary };
}

/** Importación previa del mismo archivo en este comercio, si la hay. */
export async function findPreviousImport(
  tx: Tx,
  tenantId: string,
  fileHash: string,
) {
  const [previous] = await tx
    .select({
      id: stockImports.id,
      fileName: stockImports.fileName,
      createdAt: stockImports.createdAt,
    })
    .from(stockImports)
    .where(
      and(
        eq(stockImports.tenantId, tenantId),
        eq(stockImports.fileHash, fileHash),
      ),
    )
    .orderBy(sql`${stockImports.createdAt} DESC`)
    .limit(1);
  return previous;
}

/** Serializa importaciones simultáneas del mismo archivo (hasta el commit). */
export async function lockImportFile(
  tx: Tx,
  tenantId: string,
  fileHash: string,
) {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`stock-import:${tenantId}:${fileHash}`}, 0))`,
  );
}
