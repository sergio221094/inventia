import { eq } from 'drizzle-orm';
import {
  InventoryError,
  createProduct,
  getProductStock,
  inventoryLotUnits,
  listLotUnits,
  listMovements,
  receiveStock,
  stockMovements,
} from '../../src';
import {
  TODAY,
  cleanup,
  closeAll,
  inTenant,
  newPointOfSale,
  newTenant,
  owner,
  pos,
  rowCounts,
  violatedConstraint,
} from './support';

afterEach(cleanup);
afterAll(closeAll);

async function setup() {
  const tenant = await newTenant();
  const product = await inTenant(tenant, (tx) =>
    createProduct(tx, tenant, { sku: 'SKU-1', name: 'Producto', salePrice: 1_000_000 }),
  );
  const receive = (
    extra: {
      quantity?: number;
      unitBarcodes?: string[];
      entryDate?: string;
      pointOfSaleId?: string;
      lotCode?: string;
    } = {},
  ) =>
    inTenant(tenant, (tx) =>
      receiveStock(tx, tenant, {
        productId: product.id,
        pointOfSaleId: extra.pointOfSaleId ?? pos(tenant),
        quantity: extra.quantity ?? 3,
        unitCost: 100,
        lotCode: extra.lotCode,
        unitBarcodes: extra.unitBarcodes,
        entryDate: extra.entryDate,
        today: TODAY,
      }),
    );
  return { tenant, product, receive };
}

const code = (promise: Promise<unknown>) =>
  promise.then(
    () => undefined,
    (e: InventoryError) => e.code,
  );

describe('ingreso solo por cantidad (sin códigos por unidad)', () => {
  it('crea el lote y el movimiento y no crea unidades', async () => {
    const { tenant, receive } = await setup();
    const result = await receive({ quantity: 10 });
    expect(result.units).toEqual([]);
    expect(result.lot.currentQuantity).toBe(10);
    expect(
      await inTenant(tenant, (tx) => listLotUnits(tx, tenant, result.lot.id)),
    ).toEqual([]);
    expect(await rowCounts(tenant)).toEqual({ lots: 1, movements: 1 });
  });

  it('una lista vacía de códigos equivale a no enviarlos', async () => {
    const { receive } = await setup();
    expect((await receive({ unitBarcodes: [] })).units).toEqual([]);
  });
});

describe('ingreso con códigos por unidad', () => {
  it('guarda una unidad por código, ligada al lote, la sede y el movimiento', async () => {
    const { tenant, product, receive } = await setup();
    const result = await receive({
      quantity: 3,
      unitBarcodes: [' U-1 ', 'U-2', 'U-3'],
    });
    expect(result.units.map((u) => u.unitBarcode).sort()).toEqual([
      'U-1',
      'U-2',
      'U-3',
    ]);
    for (const unit of result.units) {
      expect(unit).toMatchObject({
        tenantId: tenant,
        productId: product.id,
        pointOfSaleId: pos(tenant),
        lotId: result.lot.id,
        movementId: result.movement.id,
        status: 'in_stock',
      });
    }
  });

  it('puede etiquetar solo una parte: el resto queda como cantidad', async () => {
    const { tenant, product, receive } = await setup();
    const result = await receive({ quantity: 10, unitBarcodes: ['A', 'B'] });
    expect(result.units).toHaveLength(2);
    expect(result.lot.currentQuantity).toBe(10);
    expect(
      (
        await inTenant(tenant, (tx) =>
          getProductStock(tx, tenant, product.id, TODAY),
        )
      ).onHand,
    ).toBe(10);
  });

  it('se puede etiquetar en un segundo ingreso al mismo lote', async () => {
    const { receive } = await setup();
    const first = await receive({
      quantity: 2,
      lotCode: 'L1',
      unitBarcodes: ['A'],
    });
    const second = await receive({
      quantity: 2,
      lotCode: 'L1',
      unitBarcodes: ['B'],
    });
    expect(second.lot.id).toBe(first.lot.id);
    expect(second.lot.currentQuantity).toBe(4);
  });

  it('rechaza códigos repetidos dentro del ingreso y no guarda nada', async () => {
    const { tenant, receive } = await setup();
    expect(await code(receive({ unitBarcodes: ['X', 'Y', 'X'] }))).toBe(
      'DUPLICATE_UNIT_BARCODE',
    );
    expect(await rowCounts(tenant)).toEqual({ lots: 0, movements: 0 });
  });

  it('rechaza un código que ya existe en el comercio (aunque sea de otra sede) y revierte todo', async () => {
    const { tenant, receive } = await setup();
    await receive({ unitBarcodes: ['DUP'] });
    const other = await newPointOfSale(tenant, 'Norte');
    expect(
      await code(receive({ pointOfSaleId: other, unitBarcodes: ['DUP'] })),
    ).toBe('DUPLICATE_UNIT_BARCODE');
    // Solo quedó el primer ingreso: el segundo no dejó lote ni movimiento.
    expect(await rowCounts(tenant)).toEqual({ lots: 1, movements: 1 });
  });

  it('el mismo código sí puede existir en otro comercio', async () => {
    const a = await setup();
    const b = await setup();
    await a.receive({ unitBarcodes: ['MISMO'] });
    expect((await b.receive({ unitBarcodes: ['MISMO'] })).units).toHaveLength(
      1,
    );
  });

  it('no admite más códigos que la cantidad', async () => {
    const { tenant, receive } = await setup();
    expect(
      await code(receive({ quantity: 2, unitBarcodes: ['A', 'B', 'C'] })),
    ).toBe('UNITS_EXCEED_QUANTITY');
    expect(await rowCounts(tenant)).toEqual({ lots: 0, movements: 0 });
  });

  it('no admite códigos vacíos', async () => {
    const { receive } = await setup();
    expect(await code(receive({ unitBarcodes: ['A', '  '] }))).toBe(
      'INVALID_INPUT',
    );
  });

  it('la base impide un código duplicado aunque se salte el servicio', async () => {
    const { tenant, receive } = await setup();
    const { units } = await receive({ unitBarcodes: ['Z'] });
    const result = await violatedConstraint(
      owner.db.insert(inventoryLotUnits).values({
        tenantId: tenant,
        productId: units[0].productId,
        pointOfSaleId: units[0].pointOfSaleId,
        lotId: units[0].lotId,
        unitBarcode: 'Z',
        movementId: units[0].movementId,
      }),
    );
    expect(result.constraint).toBe('inventory_lot_units_barcode_uq');
  });

  it('una unidad no puede apuntar a un lote de otra sede (llave compuesta)', async () => {
    const { tenant, receive } = await setup();
    const { lot, movement } = await receive({});
    const other = await newPointOfSale(tenant, 'Norte');
    const result = await violatedConstraint(
      owner.db.insert(inventoryLotUnits).values({
        tenantId: tenant,
        productId: lot.productId,
        pointOfSaleId: other,
        lotId: lot.id,
        unitBarcode: 'W',
        movementId: movement.id,
      }),
    );
    expect(result.constraint).toBe('inventory_lot_units_lot_fk');
  });

  it('un comercio no ve las unidades de otro (RLS)', async () => {
    const a = await setup();
    const b = await newTenant();
    await a.receive({ unitBarcodes: ['SECRETO'] });
    const seen = await inTenant(b, (tx) => tx.select().from(inventoryLotUnits));
    expect(seen.filter((u) => u.tenantId === a.tenant)).toHaveLength(0);
  });

  it('la API no borra unidades', async () => {
    const { tenant, receive } = await setup();
    await receive({ unitBarcodes: ['K'] });
    const del = await violatedConstraint(
      inTenant(tenant, (tx) => tx.delete(inventoryLotUnits)),
    );
    expect(del.code).toBe('42501');
  });
});

describe('fecha de ingreso', () => {
  it('por defecto es hoy', async () => {
    const { receive } = await setup();
    expect((await receive()).movement.entryDate).toBe(TODAY);
  });

  it('acepta una fecha pasada y queda en el movimiento', async () => {
    const { tenant, receive } = await setup();
    const result = await receive({ entryDate: '2026-11-30' });
    expect(result.movement.entryDate).toBe('2026-11-30');
    const [saved] = await owner.db
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.id, result.movement.id));
    expect(saved.entryDate).toBe('2026-11-30');
    expect(
      (await inTenant(tenant, (tx) => listMovements(tx, tenant, {})))[0]
        .entryDate,
    ).toBe('2026-11-30');
  });

  it('rechaza una fecha futura o con formato inválido', async () => {
    const { receive } = await setup();
    expect(await code(receive({ entryDate: '2026-12-10' }))).toBe(
      'INVALID_INPUT',
    );
    expect(await code(receive({ entryDate: '10/12/2026' }))).toBe(
      'INVALID_INPUT',
    );
  });
});
