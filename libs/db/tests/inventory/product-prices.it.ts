import { sql } from 'drizzle-orm';
import {
  changeProductPrice,
  createProduct,
  listPriceHistory,
  updateProduct,
} from '../../src';
import { closeAll, cleanup, inTenant, newTenant } from './support';

afterEach(cleanup);
afterAll(closeAll);

describe('valor de venta', () => {
  it('guarda el valor inicial y lo registra como primera fila del historial', async () => {
    const tenant = await newTenant();
    const product = await inTenant(tenant, (tx) =>
      createProduct(tx, tenant, { sku: 'P1', name: 'Uno', salePrice: 12500 }),
    );

    expect(product.salePrice).toBe('12500.00');
    const history = await inTenant(tenant, (tx) =>
      listPriceHistory(tx, tenant, product.id),
    );
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      salePrice: '12500.00',
      previousPrice: null,
    });
  });

  it('sin valor inicial no crea historial (productos previos al campo)', async () => {
    const tenant = await newTenant();
    const product = await inTenant(tenant, (tx) =>
      createProduct(tx, tenant, { sku: 'P1', name: 'Uno' }),
    );
    expect(product.salePrice).toBeNull();
    expect(
      await inTenant(tenant, (tx) => listPriceHistory(tx, tenant, product.id)),
    ).toEqual([]);
  });

  it('rechaza valores de venta en cero, negativos o no numéricos', async () => {
    const tenant = await newTenant();
    for (const salePrice of [0, -10, Number.NaN]) {
      await expect(
        inTenant(tenant, (tx) =>
          createProduct(tx, tenant, { sku: 'P1', name: 'Uno', salePrice }),
        ),
      ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    }
  });

  it('cambia el valor y guarda el anterior, el motivo y el orden más reciente primero', async () => {
    const tenant = await newTenant();
    const product = await inTenant(tenant, (tx) =>
      createProduct(tx, tenant, { sku: 'P1', name: 'Uno', salePrice: 1000 }),
    );
    await inTenant(tenant, (tx) =>
      changeProductPrice(tx, tenant, product.id, { salePrice: 1200 }),
    );
    const updated = await inTenant(tenant, (tx) =>
      changeProductPrice(tx, tenant, product.id, {
        salePrice: 1150.5,
        reason: '  Promoción  ',
      }),
    );

    expect(updated.salePrice).toBe('1150.50');
    const history = await inTenant(tenant, (tx) =>
      listPriceHistory(tx, tenant, product.id),
    );
    expect(
      history.map((h) => [h.salePrice, h.previousPrice, h.reason]),
    ).toEqual([
      ['1150.50', '1200.00', 'Promoción'],
      ['1200.00', '1000.00', null],
      ['1000.00', null, null],
    ]);
  });

  it('asigna valor a un producto que no tenía', async () => {
    const tenant = await newTenant();
    const product = await inTenant(tenant, (tx) =>
      createProduct(tx, tenant, { sku: 'P1', name: 'Uno' }),
    );
    await inTenant(tenant, (tx) =>
      changeProductPrice(tx, tenant, product.id, { salePrice: 500 }),
    );
    const [entry] = await inTenant(tenant, (tx) =>
      listPriceHistory(tx, tenant, product.id),
    );
    expect(entry).toMatchObject({ salePrice: '500.00', previousPrice: null });
  });

  it('rechaza un cambio al mismo valor', async () => {
    const tenant = await newTenant();
    const product = await inTenant(tenant, (tx) =>
      createProduct(tx, tenant, { sku: 'P1', name: 'Uno', salePrice: 1000 }),
    );
    await expect(
      inTenant(tenant, (tx) =>
        changeProductPrice(tx, tenant, product.id, { salePrice: 1000.0 }),
      ),
    ).rejects.toMatchObject({ code: 'PRICE_UNCHANGED' });
  });

  it('modificar el producto no toca el valor de venta', async () => {
    const tenant = await newTenant();
    const product = await inTenant(tenant, (tx) =>
      createProduct(tx, tenant, { sku: 'P1', name: 'Uno', salePrice: 1000 }),
    );
    const updated = await inTenant(tenant, (tx) =>
      updateProduct(tx, tenant, product.id, { name: 'Uno nuevo' }),
    );
    expect(updated.salePrice).toBe('1000.00');
    expect(
      await inTenant(tenant, (tx) => listPriceHistory(tx, tenant, product.id)),
    ).toHaveLength(1);
  });

  it('el historial de otro comercio no existe para este', async () => {
    const a = await newTenant();
    const b = await newTenant();
    const product = await inTenant(a, (tx) =>
      createProduct(tx, a, { sku: 'P1', name: 'Uno', salePrice: 1000 }),
    );
    await expect(
      inTenant(b, (tx) => listPriceHistory(tx, b, product.id)),
    ).rejects.toMatchObject({ code: 'PRODUCT_NOT_FOUND' });
    await expect(
      inTenant(b, (tx) =>
        changeProductPrice(tx, b, product.id, { salePrice: 2000 }),
      ),
    ).rejects.toMatchObject({ code: 'PRODUCT_NOT_FOUND' });
  });

  it('la API no puede reescribir ni borrar el historial', async () => {
    const tenant = await newTenant();
    await inTenant(tenant, (tx) =>
      createProduct(tx, tenant, { sku: 'P1', name: 'Uno', salePrice: 1000 }),
    );
    await expect(
      inTenant(tenant, (tx) =>
        tx.execute(sql`UPDATE product_price_history SET sale_price = 1`),
      ),
    ).rejects.toThrow();
    await expect(
      inTenant(tenant, (tx) =>
        tx.execute(sql`DELETE FROM product_price_history`),
      ),
    ).rejects.toThrow();
  });
});
