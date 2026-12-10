import { asc, eq, sql } from 'drizzle-orm';
import {
  createProduct,
  findPreviousImport,
  getProductStock,
  inventoryLots,
  listLots,
  parseImportFile,
  receiveStock,
  runStockImport,
  setProductActive,
  stockImports,
  stockMovements,
  type CreateProductInput,
  type ImportMode,
  type RunImportResult,
} from '../../src';
import {
  TODAY,
  cleanup,
  closeAll,
  importCount,
  inTenant,
  newTenant,
  pos,
  owner,
  rowCounts,
  violatedConstraint,
} from './support';

afterEach(cleanup);
afterAll(closeAll);

const HEADER =
  'sku,barcode,lot_code,quantity,unit_cost,expiration_date,manufactured_date,extra_attributes,reference';
const csv = (...lines: string[]) =>
  Buffer.from([HEADER, ...lines].join('\n'), 'utf8');

class Rollback extends Error {
  constructor(readonly result: RunImportResult) {
    super('rollback');
  }
}

async function setup() {
  const tenant = await newTenant();
  const make = (sku: string, extra: Partial<CreateProductInput> = {}) =>
    inTenant(tenant, (tx) =>
      createProduct(tx, tenant, {
        sku,
        name: `Prod ${sku}`,
        salePrice: 1_000_000,
        ...extra,
      }),
    );

  const options = (mode: ImportMode) => ({
    fileName: 'datos.csv',
    fileHash: 'a'.repeat(64),
    format: 'csv' as const,
    mode,
    pointOfSaleId: pos(tenant),
    today: TODAY,
  });

  /** Importa y confirma (commit). */
  const commit = async (file: Buffer, mode: ImportMode = 'skip_invalid') => {
    const parsed = await parseImportFile(file, 'datos.csv');
    return inTenant(tenant, (tx) =>
      runStockImport(tx, tenant, parsed, options(mode)),
    );
  };
  /** Importa y descarta (lo que hace la vista previa). */
  const preview = async (file: Buffer, mode: ImportMode = 'strict') => {
    const parsed = await parseImportFile(file, 'datos.csv');
    try {
      await inTenant(tenant, async (tx) => {
        throw new Rollback(
          await runStockImport(tx, tenant, parsed, options(mode)),
        );
      });
    } catch (error) {
      if (error instanceof Rollback) return error.result;
      throw error;
    }
    throw new Error('no debía confirmar');
  };
  const lots = (productId: string) =>
    inTenant(tenant, (tx) =>
      listLots(tx, tenant, productId, { includeDepleted: true }),
    );
  const stock = (productId: string) =>
    inTenant(tenant, (tx) => getProductStock(tx, tenant, productId, TODAY));
  return { tenant, make, commit, preview, lots, stock };
}

describe('importación de existencias: filas correctas', () => {
  it('crea lotes y movimientos con origen "import", archivo y número de fila', async () => {
    const { tenant, make, commit, lots, stock } = await setup();
    const leche = await make('LECHE', { barcode: '7701' });
    const yogur = await make('YOGUR', {
      tracksLots: true,
      tracksExpiration: true,
    });

    const result = await commit(
      csv(
        'LECHE,,,24,2500.50,,,,FAC-1',
        ',7701,,6,2700,,,,',
        'YOGUR,,L-045,40,1800,2030-06-30,2026-11-20,"{""proveedor"":""ACME""}",FAC-2',
      ),
    );

    expect(result.summary).toEqual({
      totalRows: 3,
      validRows: 3,
      invalidRows: 0,
      totalQuantity: 70,
      lotsCreated: 3,
      lotsUpdated: 0,
      productsAffected: 2,
    });
    expect(result.rows.map((r) => [r.row, r.status, r.action])).toEqual([
      [2, 'valid', 'lot_created'],
      [3, 'valid', 'lot_created'],
      [4, 'valid', 'lot_created'],
    ]);
    expect(result.rows[2]).toMatchObject({
      product: { id: yogur.id },
      lotCode: 'L-045',
    });

    const movements = await owner.db
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.tenantId, tenant))
      .orderBy(asc(stockMovements.importRow));
    expect(movements).toHaveLength(3);
    expect(
      movements.map((m) => [
        m.source,
        m.importId,
        m.importRow,
        m.type,
        m.reference,
      ]),
    ).toEqual([
      ['import', result.importId, 2, 'entry', 'FAC-1'],
      ['import', result.importId, 3, 'entry', null],
      ['import', result.importId, 4, 'entry', 'FAC-2'],
    ]);

    expect((await stock(leche.id)).onHand).toBe(30);
    expect((await lots(yogur.id))[0]).toMatchObject({
      lotCode: 'L-045',
      expiresAt: '2030-06-30',
      manufacturedAt: '2026-11-20',
      attributes: { proveedor: 'ACME' },
      currentQuantity: 40,
    });

    const [audit] = await owner.db
      .select()
      .from(stockImports)
      .where(eq(stockImports.id, result.importId));
    expect(audit).toMatchObject({
      tenantId: tenant,
      fileName: 'datos.csv',
      format: 'csv',
      mode: 'skip_invalid',
      totalRows: 3,
      importedRows: 3,
      skippedRows: 0,
      totalQuantity: 70,
      lotsCreated: 3,
    });
  });

  it('crea o actualiza lotes según costo y vencimiento, igual que el ingreso manual', async () => {
    const { make, commit, lots } = await setup();
    const p = await make('P');
    const result = await commit(
      csv(
        'P,,,10,100,2030-01-01,,,', // lote nuevo
        'P,,,5,100,2030-01-01,,,', // misma tanda → suma
        'P,,,5,110,2030-01-01,,,', // otro costo → lote nuevo
        'P,,,5,100,2030-02-01,,,', // otro vencimiento → lote nuevo
      ),
    );
    expect(result.rows.map((r) => r.action)).toEqual([
      'lot_created',
      'lot_updated',
      'lot_created',
      'lot_created',
    ]);
    expect(result.summary).toMatchObject({
      lotsCreated: 3,
      lotsUpdated: 0,
      totalQuantity: 25,
    });
    const all = await lots(p.id);
    expect(all).toHaveLength(3);
    expect(
      all.find((l) => l.unitCost === '100.0000' && l.expiresAt === '2030-01-01')
        ?.currentQuantity,
    ).toBe(15);
  });

  it('sumar a un lote que ya existía cuenta como lote actualizado', async () => {
    const { tenant, make, commit, lots } = await setup();
    const p = await make('P', { tracksLots: true });
    await inTenant(tenant, (tx) =>
      receiveStock(tx, tenant, {
        pointOfSaleId: pos(tenant),
        productId: p.id,
        quantity: 10,
        unitCost: 100,
        lotCode: 'A',
        today: TODAY,
      }),
    );
    const result = await commit(csv('P,,A,5,100,,,,', 'P,,A,5,100,,,,'));
    expect(result.summary).toMatchObject({
      validRows: 2,
      lotsCreated: 0,
      lotsUpdated: 1,
      totalQuantity: 10,
    });
    expect((await lots(p.id))[0]).toMatchObject({
      currentQuantity: 20,
      initialQuantity: 20,
    });
  });

  it('el ingreso manual sigue marcándose como "manual", sin archivo', async () => {
    const { tenant, make } = await setup();
    const p = await make('P');
    const { movement } = await inTenant(tenant, (tx) =>
      receiveStock(tx, tenant, {
        pointOfSaleId: pos(tenant),
        productId: p.id,
        quantity: 1,
        unitCost: 1,
        today: TODAY,
      }),
    );
    expect(movement).toMatchObject({
      source: 'manual',
      importId: null,
      importRow: null,
    });
  });

  it('procesa cientos de filas', async () => {
    const { make, commit, stock } = await setup();
    const p = await make('P');
    const rows = Array.from(
      { length: 300 },
      (_, i) => `P,,,1,${100 + (i % 3)},,,,`,
    );
    const started = Date.now();
    const result = await commit(csv(...rows));
    expect(result.summary).toMatchObject({
      validRows: 300,
      lotsCreated: 3,
      totalQuantity: 300,
    });
    expect((await stock(p.id)).onHand).toBe(300);
    expect(Date.now() - started).toBeLessThan(15000);
  });
});

describe('importación de existencias: filas inválidas', () => {
  it('reporta número de fila, columna y motivo de cada error; las válidas siguen', async () => {
    const { make, commit, stock } = await setup();
    const p = await make('P');
    const result = await commit(
      csv(
        'P,,,10,100,,,,', // 2 ok
        'P,,,0,100,,,,', // 3 cantidad
        'P,,,5,-1,,,,', // 4 costo
        'P,,,5,1,31/02/2030,,,', // 5 fecha
        'P,,,7,100,,,,', // 6 ok
      ),
    );
    expect(result.summary).toMatchObject({
      totalRows: 5,
      validRows: 2,
      invalidRows: 3,
      totalQuantity: 17,
    });
    expect(
      result.rows
        .filter((r) => r.status === 'error')
        .map((r) => [r.row, r.errors[0].field, r.errors[0].code]),
    ).toEqual([
      [3, 'quantity', 'INVALID_QUANTITY'],
      [4, 'unit_cost', 'INVALID_UNIT_COST'],
      [5, 'expiration_date', 'INVALID_DATE'],
    ]);
    expect(result.rows[1].errors[0].message).toMatch(/quantity.*entero/);
    expect((await stock(p.id)).onHand).toBe(17);
  });

  it('producto inexistente: por SKU, por código de barras y por inconsistencia entre ambos', async () => {
    const { make, commit } = await setup();
    await make('A', { barcode: '111' });
    await make('B', { barcode: '222' });
    const result = await commit(
      csv(
        'NO-EXISTE,,,1,1,,,,', // 2
        ',999,,1,1,,,,', // 3
        'A,222,,1,1,,,,', // 4 sku y barcode de productos distintos
        'A,999,,1,1,,,,', // 5 el barcode no es de A
        'A,111,,1,1,,,,', // 6 ok: ambos coinciden
        ',,,1,1,,,,x', // 7 sin producto
      ),
    );
    expect(
      result.rows.map((r) => [
        r.row,
        r.status,
        r.errors[0]?.code,
        r.errors[0]?.field,
      ]),
    ).toEqual([
      [2, 'error', 'PRODUCT_NOT_FOUND', 'sku'],
      [3, 'error', 'PRODUCT_NOT_FOUND', 'barcode'],
      [4, 'error', 'PRODUCT_MISMATCH', 'barcode'],
      [5, 'error', 'PRODUCT_MISMATCH', 'barcode'],
      [6, 'valid', undefined, undefined],
      [7, 'error', 'PRODUCT_REQUIRED', 'sku'],
    ]);
    expect(result.rows[0].errors[0].message).toContain('NO-EXISTE');
  });

  it('un producto de otro comercio no existe para este', async () => {
    const { commit } = await setup();
    const other = await setup();
    await other.make('AJENO');
    const result = await commit(csv('AJENO,,,1,1,,,,'));
    expect(result.rows[0].errors[0].code).toBe('PRODUCT_NOT_FOUND');
  });

  it('producto inactivo', async () => {
    const { tenant, make, commit } = await setup();
    const p = await make('P');
    await inTenant(tenant, (tx) => setProductActive(tx, tenant, p.id, false));
    const result = await commit(csv('P,,,1,1,,,,'));
    expect(result.rows[0].errors[0]).toMatchObject({
      code: 'PRODUCT_INACTIVE',
      field: 'sku',
    });
  });

  describe('consistencia de lotes', () => {
    it('el producto exige lote, vencimiento y no recibe mercancía vencida', async () => {
      const { make, commit } = await setup();
      await make('LOTES', { tracksLots: true });
      await make('PERECE', { tracksExpiration: true });
      const result = await commit(
        csv(
          'LOTES,,,1,1,,,,', // sin código
          'PERECE,,,1,1,,,,', // sin vencimiento
          'PERECE,,,1,1,2026-12-08,,,', // vencido (hoy = 2026-12-09)
          'PERECE,,,1,1,2026-12-09,,,', // vence hoy: válido
        ),
      );
      expect(
        result.rows.map((r) => [r.errors[0]?.code, r.errors[0]?.field]),
      ).toEqual([
        ['LOT_CODE_REQUIRED', 'lot_code'],
        ['EXPIRATION_REQUIRED', 'expiration_date'],
        ['LOT_EXPIRED', 'expiration_date'],
        [undefined, undefined],
      ]);
    });

    it('el mismo código de lote con otro costo o vencimiento choca con el lote existente', async () => {
      const { tenant, make, commit, lots } = await setup();
      const p = await make('P', { tracksLots: true });
      await inTenant(tenant, (tx) =>
        receiveStock(tx, tenant, {
          pointOfSaleId: pos(tenant),
          productId: p.id,
          quantity: 10,
          unitCost: 100,
          lotCode: 'A',
          expiresAt: '2030-01-01',
          today: TODAY,
        }),
      );
      const result = await commit(
        csv(
          'P,,A,1,120,2030-01-01,,,', // otro costo
          'P,,A,1,100,2030-05-05,,,', // otro vencimiento
          'P,,A,1,100,2030-01-01,,,', // igual: suma
        ),
      );
      expect(result.rows.map((r) => r.errors[0]?.code)).toEqual([
        'LOT_CONFLICT',
        'LOT_CONFLICT',
        undefined,
      ]);
      expect(result.rows[0].errors[0].message).toMatch(/otro costo o fecha/);
      expect((await lots(p.id))[0].currentQuantity).toBe(11);
    });

    it('el mismo código dentro del archivo con datos distintos: la primera fila define el lote', async () => {
      const { make, commit, lots } = await setup();
      const p = await make('P', { tracksLots: true });
      const result = await commit(
        csv('P,,N1,4,100,,,,', 'P,,N1,4,100,,,,', 'P,,N1,4,150,,,,'),
      );
      expect(
        result.rows.map((r) => [r.row, r.status, r.action ?? r.errors[0].code]),
      ).toEqual([
        [2, 'valid', 'lot_created'],
        [3, 'valid', 'lot_updated'],
        [4, 'error', 'LOT_CONFLICT'],
      ]);
      expect((await lots(p.id))[0].currentQuantity).toBe(8);
    });

    it('un lote bloqueado no recibe filas', async () => {
      const { tenant, make, commit } = await setup();
      const p = await make('P', { tracksLots: true });
      const { lot } = await inTenant(tenant, (tx) =>
        receiveStock(tx, tenant, {
          pointOfSaleId: pos(tenant),
          productId: p.id,
          quantity: 3,
          unitCost: 1,
          lotCode: 'B',
          today: TODAY,
        }),
      );
      await owner.db
        .update(inventoryLots)
        .set({ status: 'blocked' })
        .where(eq(inventoryLots.id, lot.id));
      const result = await commit(csv('P,,B,1,1,,,,'));
      expect(result.rows[0].errors[0].code).toBe('LOT_BLOCKED');
    });
  });
});

describe('importación de existencias: atomicidad', () => {
  it('una fila que falla no deshace las anteriores ni impide las siguientes (SAVEPOINT por fila)', async () => {
    const { make, commit, stock, tenant } = await setup();
    const p = await make('P', { tracksLots: true });
    const result = await commit(
      csv('P,,A,10,100,,,,', 'P,,A,5,999,,,,', 'P,,B,7,100,,,,'),
    );
    expect(result.rows.map((r) => r.status)).toEqual([
      'valid',
      'error',
      'valid',
    ]);
    expect((await stock(p.id)).onHand).toBe(17);
    expect((await rowCounts(tenant)).movements).toBe(2);
  });

  it('modo estricto: si hay errores, el llamador descarta todo y no queda lote, movimiento ni registro', async () => {
    const { tenant, make, preview, stock } = await setup();
    const p = await make('P');
    const result = await preview(
      csv('P,,,10,100,,,,', 'NO-EXISTE,,,1,1,,,,', 'P,,,5,100,,,,'),
    );
    // El reporte describe lo que habría pasado…
    expect(result.summary).toMatchObject({ validRows: 2, invalidRows: 1 });
    expect(result.rows[0]).toMatchObject({
      status: 'valid',
      action: 'lot_created',
      lotCode: expect.stringMatching(/^LOT-/),
    });
    // …pero nada se guardó.
    expect(await rowCounts(tenant)).toEqual({ lots: 0, movements: 0 });
    expect(await importCount(tenant)).toBe(0);
    expect((await stock(p.id)).onHand).toBe(0);
  });

  it('la vista previa muestra los mismos códigos de lote que luego se generan al importar', async () => {
    const { make, preview, commit } = await setup();
    await make('P');
    const file = csv('P,,,10,100,,,,', 'P,,,5,200,,,,');
    const planned = (await preview(file)).rows.map((r) => r.lotCode);
    const real = (await commit(file)).rows.map((r) => r.lotCode);
    expect(planned).toEqual(real);
  });

  it('un error inesperado (no de fila) revierte toda la importación', async () => {
    const { tenant, make } = await setup();
    await make('P');
    const parsed = await parseImportFile(
      csv('P,,,10,100,,,,', 'P,,,5,100,,,,'),
      'a.csv',
    );
    await expect(
      inTenant(tenant, async (tx) => {
        await runStockImport(tx, tenant, parsed, {
          fileName: 'a.csv',
          fileHash: 'b'.repeat(64),
          format: 'csv',
          mode: 'strict',
          pointOfSaleId: pos(tenant),
          today: TODAY,
        });
        throw new Error('falló algo después');
      }),
    ).rejects.toThrow('falló algo después');
    expect(await rowCounts(tenant)).toEqual({ lots: 0, movements: 0 });
    expect(await importCount(tenant)).toBe(0);
  });

  it('dos importaciones simultáneas de productos en distinto orden no se bloquean ni duplican lotes', async () => {
    const { make, commit, stock } = await setup();
    const [a, b] = [await make('A'), await make('B')];
    const results = await Promise.all([
      commit(csv('A,,,1,10,,,,', 'B,,,2,10,,,,')),
      commit(csv('B,,,2,10,,,,', 'A,,,1,10,,,,')),
      commit(csv('A,,,1,10,,,,', 'B,,,2,10,,,,')),
    ]);
    results.forEach((r) => expect(r.summary.invalidRows).toBe(0));
    expect(await stock(a.id)).toMatchObject({ onHand: 3, activeLots: 1 });
    expect(await stock(b.id)).toMatchObject({ onHand: 6, activeLots: 1 });
  });
});

describe('registro de importaciones', () => {
  it('encuentra una importación previa del mismo archivo, solo dentro del comercio', async () => {
    const { tenant, make, commit } = await setup();
    await make('P');
    const other = await newTenant();
    expect(
      await inTenant(tenant, (tx) =>
        findPreviousImport(tx, tenant, 'a'.repeat(64)),
      ),
    ).toBeUndefined();

    const { importId } = await commit(csv('P,,,1,1,,,,'));
    const previous = await inTenant(tenant, (tx) =>
      findPreviousImport(tx, tenant, 'a'.repeat(64)),
    );
    expect(previous).toMatchObject({ id: importId, fileName: 'datos.csv' });
    expect(
      await inTenant(other, (tx) =>
        findPreviousImport(tx, other, 'a'.repeat(64)),
      ),
    ).toBeUndefined();
  });
});

describe('restricciones en la base de datos', () => {
  it('un movimiento importado exige su archivo; uno manual no puede traer archivo ni fila', async () => {
    const { tenant, make, commit } = await setup();
    const p = await make('P');
    const { importId } = await commit(csv('P,,,1,1,,,,'));
    const [lot] = await owner.db
      .select()
      .from(inventoryLots)
      .where(eq(inventoryLots.tenantId, tenant));
    const insert = (
      source: string,
      importIdValue: string | null,
      row: number | null,
    ) =>
      violatedConstraint(
        owner.db.execute(sql`INSERT INTO stock_movements
          (tenant_id, product_id, point_of_sale_id, lot_id, type, quantity_delta, quantity_after, unit_cost, source, import_id, import_row)
          VALUES (${tenant}, ${p.id}, ${lot.pointOfSaleId}, ${lot.id}, 'entry', 1, 1, 1, ${source}::stock_movement_source, ${importIdValue}, ${row})`),
      );
    expect((await insert('import', null, null)).constraint).toBe(
      'stock_movements_source_ck',
    );
    expect((await insert('manual', importId, null)).constraint).toBe(
      'stock_movements_source_ck',
    );
    expect((await insert('manual', null, 7)).constraint).toBe(
      'stock_movements_source_ck',
    );
  });

  it('un movimiento no puede apuntar a la importación de otro comercio', async () => {
    const a = await setup();
    const b = await setup();
    const pa = await a.make('P');
    await b.make('P');
    const { importId } = await b.commit(csv('P,,,1,1,,,,'));
    const { lot } = await inTenant(a.tenant, (tx) =>
      receiveStock(tx, a.tenant, {
        pointOfSaleId: pos(a.tenant),
        productId: pa.id,
        quantity: 1,
        unitCost: 1,
        today: TODAY,
      }),
    );
    const result = await violatedConstraint(
      owner.db.execute(sql`INSERT INTO stock_movements
        (tenant_id, product_id, point_of_sale_id, lot_id, type, quantity_delta, quantity_after, unit_cost, source, import_id, import_row)
        VALUES (${a.tenant}, ${pa.id}, ${lot.pointOfSaleId}, ${lot.id}, 'entry', 1, 1, 1, 'import', ${importId}, 2)`),
    );
    expect(result.constraint).toBe('stock_movements_import_fk');
  });

  it('la API no borra importaciones y un comercio no ve las de otro (RLS)', async () => {
    const a = await setup();
    const b = await setup();
    await a.make('P');
    await a.commit(csv('P,,,1,1,,,,'));
    const del = await violatedConstraint(
      inTenant(a.tenant, (tx) => tx.execute(sql`DELETE FROM stock_imports`)),
    );
    expect(del.code).toBe('42501');
    const seen = await inTenant(b.tenant, (tx) =>
      tx.select().from(stockImports),
    );
    expect(seen.filter((i) => i.tenantId === a.tenant)).toEqual([]);
  });
});
