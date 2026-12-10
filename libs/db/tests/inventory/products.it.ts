import { sql } from 'drizzle-orm';
import {
  createProduct,
  getProductStock,
  receiveStock,
  setProductActive,
} from '../../src';
import {
  TODAY,
  closeAll,
  cleanup,
  inTenant,
  newTenant,
  pos,
  owner,
  violatedConstraint,
} from './support';

afterEach(cleanup);
afterAll(closeAll);

describe('productos', () => {
  it('crea un producto con valores por defecto y sin columna de stock', async () => {
    const tenant = await newTenant();
    const product = await inTenant(tenant, (tx) =>
      createProduct(tx, tenant, {
        sku: '  LECHE-1L ',
        name: 'Leche entera 1L',
        barcode: ' 7701234567890 ',
      }),
    );

    expect(product).toMatchObject({
      tenantId: tenant,
      sku: 'LECHE-1L',
      barcode: '7701234567890',
      unit: 'unit',
      tracksExpiration: false,
      tracksLots: false,
      attributes: {},
      active: true,
    });
    // El stock se deriva de los lotes: el producto no guarda ninguna cantidad.
    expect(
      Object.keys(product).filter((k) => /stock|quantity/i.test(k)),
    ).toEqual([]);
    expect(
      await inTenant(tenant, (tx) =>
        getProductStock(tx, tenant, product.id, TODAY),
      ),
    ).toEqual({
      onHand: 0,
      expired: 0,
      available: 0,
      blocked: 0,
      activeLots: 0,
    });
  });

  it('guarda las características base y las banderas de lote y vencimiento', async () => {
    const tenant = await newTenant();
    const product = await inTenant(tenant, (tx) =>
      createProduct(tx, tenant, {
        sku: 'YOG-01',
        name: 'Yogur',
        tracksLots: true,
        tracksExpiration: true,
        attributes: { brand: 'Alpina', sabor: 'fresa' },
      }),
    );
    expect(product).toMatchObject({
      tracksLots: true,
      tracksExpiration: true,
      attributes: { brand: 'Alpina', sabor: 'fresa' },
    });
  });

  it('rechaza SKU duplicado en el mismo comercio pero lo permite en otro', async () => {
    const [a, b] = [await newTenant(), await newTenant()];
    await inTenant(a, (tx) => createProduct(tx, a, { sku: 'X1', name: 'Uno' }));

    await expect(
      inTenant(a, (tx) => createProduct(tx, a, { sku: 'X1', name: 'Otro' })),
    ).rejects.toMatchObject({ code: 'DUPLICATE_SKU' });
    await expect(
      inTenant(b, (tx) => createProduct(tx, b, { sku: 'X1', name: 'Uno' })),
    ).resolves.toMatchObject({ sku: 'X1', tenantId: b });
  });

  it('rechaza código de barras duplicado, pero admite varios productos sin código', async () => {
    const tenant = await newTenant();
    await inTenant(tenant, (tx) =>
      createProduct(tx, tenant, { sku: 'A', name: 'A', barcode: '123' }),
    );

    await expect(
      inTenant(tenant, (tx) =>
        createProduct(tx, tenant, { sku: 'B', name: 'B', barcode: '123' }),
      ),
    ).rejects.toMatchObject({ code: 'DUPLICATE_BARCODE' });

    await inTenant(tenant, async (tx) => {
      await createProduct(tx, tenant, { sku: 'C', name: 'C' });
      await createProduct(tx, tenant, { sku: 'D', name: 'D', barcode: '  ' });
    });
  });

  it.each([
    ['sku vacío', { sku: '   ', name: 'Algo' }],
    ['nombre vacío', { sku: 'S1', name: '  ' }],
  ])('valida la entrada: %s', async (_label, input) => {
    const tenant = await newTenant();
    await expect(
      inTenant(tenant, (tx) => createProduct(tx, tenant, input)),
    ).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
  });

  it('la base de datos también rechaza SKU con espacios o vacío (CHECK)', async () => {
    const tenant = await newTenant();
    const result = await violatedConstraint(
      owner.db.execute(
        sql`INSERT INTO products (tenant_id, sku, name) VALUES (${tenant}, ' X ', 'n')`,
      ),
    );
    expect(result.constraint).toBe('products_sku_ck');
  });

  it('no deja desactivar un producto con existencias; sí cuando está en cero', async () => {
    const tenant = await newTenant();
    const product = await inTenant(tenant, (tx) =>
      createProduct(tx, tenant, { sku: 'P', name: 'P', salePrice: 100 }),
    );
    await inTenant(tenant, (tx) =>
      receiveStock(tx, tenant, {
        pointOfSaleId: pos(tenant),
        productId: product.id,
        quantity: 5,
        unitCost: 10,
        today: TODAY,
      }),
    );

    await expect(
      inTenant(tenant, (tx) => setProductActive(tx, tenant, product.id, false)),
    ).rejects.toMatchObject({ code: 'PRODUCT_HAS_STOCK' });

    const empty = await inTenant(tenant, (tx) =>
      createProduct(tx, tenant, { sku: 'Q', name: 'Q' }),
    );
    const off = await inTenant(tenant, (tx) =>
      setProductActive(tx, tenant, empty.id, false),
    );
    expect(off.active).toBe(false);
    await expect(
      inTenant(tenant, (tx) =>
        receiveStock(tx, tenant, {
          pointOfSaleId: pos(tenant),
          productId: empty.id,
          quantity: 1,
          unitCost: 1,
          today: TODAY,
        }),
      ),
    ).rejects.toMatchObject({ code: 'PRODUCT_INACTIVE' });
  });
});
