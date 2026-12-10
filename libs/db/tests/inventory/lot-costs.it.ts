import {
  changeProductPrice,
  createProduct,
  parseImportFile,
  receiveStock,
  runStockImport,
  type CreateProductInput,
  type ReceiveStockInput,
} from '../../src';
import { TODAY, closeAll, cleanup, inTenant, newTenant, pos } from './support';

afterEach(cleanup);
afterAll(closeAll);

async function setup(product: Partial<CreateProductInput> = {}) {
  const tenant = await newTenant();
  const p = await inTenant(tenant, (tx) =>
    createProduct(tx, tenant, {
      sku: 'AGU-1',
      name: 'Aguardiente 750ml',
      salePrice: 25000,
      ...product,
    }),
  );
  const receive = (input: Omit<ReceiveStockInput, 'productId'>) =>
    inTenant(tenant, (tx) =>
      receiveStock(tx, tenant, {
        pointOfSaleId: pos(tenant),
        productId: p.id,
        today: TODAY,
        ...input,
      }),
    );
  return { tenant, product: p, receive };
}

describe('costo por tanda y margen de ganancia', () => {
  it('calcula el costo unitario con el costo del lote y los adicionales, y guarda el desglose', async () => {
    const { receive } = await setup();
    // Caja de 20 botellas a $360.000 + $10.000 de envío → $18.500 c/u.
    const { lot, movement } = await receive({
      quantity: 20,
      lotCost: 360000,
      additionalCosts: 10000,
    });

    expect(lot.unitCost).toBe('18500.0000');
    expect(movement).toMatchObject({
      unitCost: '18500.0000',
      lotCost: '360000.00',
      additionalCosts: '10000.00',
    });
  });

  it('los costos adicionales son opcionales (0)', async () => {
    const { receive } = await setup();
    const { lot, movement } = await receive({ quantity: 3, lotCost: 10000 });
    // 10000 / 3 se redondea a 4 decimales, pero el desglose queda exacto.
    expect(lot.unitCost).toBe('3333.3333');
    expect(movement).toMatchObject({
      lotCost: '10000.00',
      additionalCosts: '0.00',
    });
  });

  it('la misma tanda por costo del lote se suma al mismo lote', async () => {
    const { receive } = await setup();
    const first = await receive({ quantity: 10, lotCost: 180000 });
    const second = await receive({
      quantity: 20,
      lotCost: 350000,
      additionalCosts: 10000,
    });
    expect(second.lotCreated).toBe(false);
    expect(second.lot.id).toBe(first.lot.id);
    expect(second.lot.currentQuantity).toBe(30);
  });

  it('con costo unitario directo no hay desglose', async () => {
    const { receive } = await setup();
    const { movement } = await receive({ quantity: 2, unitCost: 1000 });
    expect(movement).toMatchObject({ lotCost: null, additionalCosts: null });
  });

  it('rechaza combinar unitCost con lotCost y adicionales sin lotCost', async () => {
    const { receive } = await setup();
    await expect(
      receive({ quantity: 2, unitCost: 1000, lotCost: 2000 }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(
      receive({ quantity: 2, unitCost: 1000, additionalCosts: 50 }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(receive({ quantity: 2, lotCost: -1 })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    await expect(
      receive({ quantity: 2, lotCost: 100, additionalCosts: -1 }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('exige margen: el costo por unidad debe ser menor que el valor de venta', async () => {
    const { receive } = await setup();
    // 20 × 25.000 = 500.000: costo igual al valor de venta → sin margen.
    await expect(
      receive({ quantity: 20, lotCost: 490000, additionalCosts: 10000 }),
    ).rejects.toMatchObject({ code: 'NO_PROFIT_MARGIN' });
    await expect(
      receive({ quantity: 1, unitCost: 30000 }),
    ).rejects.toMatchObject({ code: 'NO_PROFIT_MARGIN' });
    // Un peso por debajo sí deja margen.
    await expect(
      receive({ quantity: 1, unitCost: 24999 }),
    ).resolves.toBeDefined();
  });

  it('sumar a un lote existente se valida contra el valor de venta actual', async () => {
    const { tenant, product, receive } = await setup();
    const { lot } = await receive({ quantity: 5, unitCost: 20000 });
    await inTenant(tenant, (tx) =>
      changeProductPrice(tx, tenant, product.id, { salePrice: 19000 }),
    );
    await expect(receive({ quantity: 1, lotId: lot.id })).rejects.toMatchObject(
      { code: 'NO_PROFIT_MARGIN' },
    );
  });

  it('un producto sin valor de venta no admite existencias hasta que se le asigne', async () => {
    const { tenant, product, receive } = await setup({ salePrice: undefined });
    await expect(
      receive({ quantity: 1, unitCost: 1000 }),
    ).rejects.toMatchObject({ code: 'NO_SALE_PRICE' });
    await inTenant(tenant, (tx) =>
      changeProductPrice(tx, tenant, product.id, { salePrice: 2000 }),
    );
    await expect(
      receive({ quantity: 1, unitCost: 1000 }),
    ).resolves.toBeDefined();
  });

  it('la importación aplica la misma regla por fila', async () => {
    const { tenant } = await setup();
    const csv = [
      'sku,quantity,unit_cost',
      'AGU-1,2,18500',
      'AGU-1,1,26000',
    ].join('\n');
    const parsed = await parseImportFile(Buffer.from(csv), 'margen.csv');
    const report = await inTenant(tenant, (tx) =>
      runStockImport(tx, tenant, parsed, {
        fileName: 'margen.csv',
        fileHash: 'b'.repeat(64),
        format: 'csv',
        mode: 'skip_invalid',
        pointOfSaleId: pos(tenant),
        today: TODAY,
      }),
    );
    expect(report.summary.validRows).toBe(1);
    expect(report.rows[1].errors[0]).toMatchObject({
      code: 'NO_PROFIT_MARGIN',
      field: 'unit_cost',
    });
  });

  it('la importación rechaza la fila de un producto sin valor de venta', async () => {
    const { tenant } = await setup({ salePrice: undefined });
    const csv = ['sku,quantity,unit_cost', 'AGU-1,2,18500'].join('\n');
    const parsed = await parseImportFile(Buffer.from(csv), 'sin-valor.csv');
    const report = await inTenant(tenant, (tx) =>
      runStockImport(tx, tenant, parsed, {
        fileName: 'sin-valor.csv',
        fileHash: 'c'.repeat(64),
        format: 'csv',
        mode: 'skip_invalid',
        pointOfSaleId: pos(tenant),
        today: TODAY,
      }),
    );
    expect(report.summary.validRows).toBe(0);
    expect(report.rows[0].errors[0]).toMatchObject({
      code: 'NO_SALE_PRICE',
      field: 'sku',
    });
  });
});
