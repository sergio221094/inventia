import {
  InventoryError,
  adjustStock,
  createProduct,
  getProductStock,
  issueStock,
  listLots,
  listMovements,
  listProducts,
  receiveStock,
} from '../../src';
import {
  TODAY,
  cleanup,
  closeAll,
  inTenant,
  newPointOfSale,
  newTenant,
  pos,
} from './support';

afterEach(cleanup);
afterAll(closeAll);

/** Comercio con un producto y dos sedes (la de prueba y "Norte"). */
async function setup() {
  const tenant = await newTenant();
  const main = pos(tenant);
  const north = await newPointOfSale(tenant, 'Norte');
  const product = await inTenant(tenant, (tx) =>
    createProduct(tx, tenant, { sku: 'SKU-1', name: 'Producto', salePrice: 1_000_000 }),
  );
  const receive = (
    pointOfSaleId: string,
    quantity: number,
    extra: { lotCode?: string; unitCost?: number } = {},
  ) =>
    inTenant(tenant, (tx) =>
      receiveStock(tx, tenant, {
        productId: product.id,
        pointOfSaleId,
        quantity,
        unitCost: extra.unitCost ?? 100,
        lotCode: extra.lotCode,
        today: TODAY,
      }),
    );
  return { tenant, main, north, product, receive };
}

const code = async (promise: Promise<unknown>) =>
  promise.then(
    () => undefined,
    (e: InventoryError) => e.code,
  );

describe('inventario independiente por punto de venta', () => {
  it('cada sede tiene su propio stock y lotes; sin filtro se suman', async () => {
    const { tenant, main, north, product, receive } = await setup();
    await receive(main, 10);
    await receive(north, 4);

    const stock = (posId?: string) =>
      inTenant(tenant, (tx) =>
        getProductStock(tx, tenant, product.id, TODAY, posId),
      );
    expect((await stock(main)).onHand).toBe(10);
    expect((await stock(north)).onHand).toBe(4);
    expect((await stock()).onHand).toBe(14);

    const lots = await inTenant(tenant, (tx) =>
      listLots(tx, tenant, product.id),
    );
    expect(lots).toHaveLength(2);
    expect(lots.map((l) => l.pointOfSaleId).sort()).toEqual(
      [main, north].sort(),
    );
    expect(
      await inTenant(tenant, (tx) =>
        listLots(tx, tenant, product.id, { pointOfSaleId: north }),
      ),
    ).toHaveLength(1);
  });

  it('el mismo código de lote puede existir en dos sedes sin mezclarse', async () => {
    const { main, north, receive } = await setup();
    const a = await receive(main, 5, { lotCode: 'L1', unitCost: 100 });
    // Otro costo en otra sede: no es conflicto, es otro lote.
    const b = await receive(north, 7, { lotCode: 'L1', unitCost: 250 });
    expect(a.lotCreated && b.lotCreated).toBe(true);
    expect(a.lot.id).not.toBe(b.lot.id);
    expect(b.lot.currentQuantity).toBe(7);
    // En la misma sede, otro costo con el mismo código sigue siendo conflicto.
    expect(await code(receive(main, 1, { lotCode: 'L1', unitCost: 999 }))).toBe(
      'LOT_CONFLICT',
    );
  });

  it('el código de lote automático se numera por sede', async () => {
    const { main, north, receive } = await setup();
    expect((await receive(main, 1)).lot.lotCode).toBe('LOT-20261209-001');
    expect((await receive(north, 1)).lot.lotCode).toBe('LOT-20261209-001');
  });

  it('las salidas solo descuentan de la sede indicada', async () => {
    const { tenant, main, north, product, receive } = await setup();
    await receive(main, 3);
    await receive(north, 10);

    expect(
      await code(
        inTenant(tenant, (tx) =>
          issueStock(tx, tenant, {
            productId: product.id,
            pointOfSaleId: main,
            quantity: 5,
            today: TODAY,
          }),
        ),
      ),
    ).toBe('INSUFFICIENT_STOCK');

    await inTenant(tenant, (tx) =>
      issueStock(tx, tenant, {
        productId: product.id,
        pointOfSaleId: north,
        quantity: 4,
        today: TODAY,
      }),
    );
    const stock = (posId: string) =>
      inTenant(tenant, (tx) =>
        getProductStock(tx, tenant, product.id, TODAY, posId),
      );
    expect((await stock(main)).onHand).toBe(3);
    expect((await stock(north)).onHand).toBe(6);
  });

  it('no se puede sacar de un lote de otra sede', async () => {
    const { tenant, main, north, product, receive } = await setup();
    const { lot } = await receive(north, 5);
    expect(
      await code(
        inTenant(tenant, (tx) =>
          issueStock(tx, tenant, {
            productId: product.id,
            pointOfSaleId: main,
            lotId: lot.id,
            quantity: 1,
            today: TODAY,
          }),
        ),
      ),
    ).toBe('LOT_NOT_FOUND');
  });

  it('los movimientos llevan la sede del lote y se pueden filtrar', async () => {
    const { tenant, main, north, product, receive } = await setup();
    await receive(main, 5);
    const { lot } = await receive(north, 2);
    await inTenant(tenant, (tx) =>
      adjustStock(tx, tenant, { lotId: lot.id, delta: -1, reason: 'merma' }),
    );
    const movements = await inTenant(tenant, (tx) =>
      listMovements(tx, tenant, {
        productId: product.id,
        pointOfSaleId: north,
      }),
    );
    expect(movements).toHaveLength(2);
    expect(movements.every((m) => m.pointOfSaleId === north)).toBe(true);
  });

  it('el listado de productos muestra el stock de la sede elegida o el total', async () => {
    const { tenant, main, north, receive } = await setup();
    await receive(main, 10);
    await receive(north, 4);
    const onHand = async (posId?: string) =>
      (
        await inTenant(tenant, (tx) =>
          listProducts(tx, tenant, { pointOfSaleId: posId }),
        )
      ).items[0].onHand;
    expect(await onHand()).toBe(14);
    expect(await onHand(main)).toBe(10);
    expect(await onHand(north)).toBe(4);
  });

  it('un producto es del comercio: se ve aunque la sede no tenga existencias', async () => {
    const { tenant, north } = await setup();
    const page = await inTenant(tenant, (tx) =>
      listProducts(tx, tenant, { pointOfSaleId: north }),
    );
    expect(page.total).toBe(1);
    expect(page.items[0].onHand).toBe(0);
  });

  describe('validación de la sede', () => {
    it('es obligatoria al recibir', async () => {
      const { tenant, product } = await setup();
      expect(
        await code(
          inTenant(tenant, (tx) =>
            receiveStock(tx, tenant, {
              productId: product.id,
              quantity: 1,
              unitCost: 1,
              today: TODAY,
            } as never),
          ),
        ),
      ).toBe('POINT_OF_SALE_REQUIRED');
    });

    it('debe existir en el comercio (una de otro comercio no sirve)', async () => {
      const { tenant, receive } = await setup();
      const foreign = pos(await newTenant());
      expect(await code(receive(foreign, 1))).toBe('POINT_OF_SALE_NOT_FOUND');
      expect(tenant).toBeTruthy();
    });

    it('no recibe mercancía una sede inactiva', async () => {
      const { receive, tenant } = await setup();
      const closed = await newPointOfSale(tenant, 'Cerrada', false);
      expect(await code(receive(closed, 1))).toBe('POINT_OF_SALE_INACTIVE');
    });

    it('filtrar por una sede inexistente es un error, no una lista vacía', async () => {
      const { tenant } = await setup();
      expect(
        await code(
          inTenant(tenant, (tx) =>
            listProducts(tx, tenant, {
              pointOfSaleId: '00000000-0000-4000-8000-000000000000',
            }),
          ),
        ),
      ).toBe('POINT_OF_SALE_NOT_FOUND');
    });
  });
});
