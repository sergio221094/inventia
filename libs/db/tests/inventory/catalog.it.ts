import {
  createProduct,
  findProduct,
  listLots,
  listMovements,
  listProducts,
  lockProducts,
  receiveStock,
  setLotBlocked,
  updateProduct,
} from '../../src';
import {
  TODAY,
  cleanup,
  closeAll,
  inTenant,
  newTenant,
  pos,
  rowCounts,
} from './support';

afterEach(cleanup);
afterAll(closeAll);

async function catalog() {
  const tenant = await newTenant();
  const run = <T>(work: Parameters<typeof inTenant<T>>[1]) =>
    inTenant(tenant, work);
  const make = (
    sku: string,
    name: string,
    extra: Record<string, unknown> = {},
  ) =>
    run((tx) =>
      createProduct(tx, tenant, { sku, name, salePrice: 1_000_000, ...extra }),
    );
  return { tenant, run, make };
}

describe('findProduct: id, SKU o código de barras', () => {
  it('resuelve el mismo producto por las tres vías', async () => {
    const { tenant, run, make } = await catalog();
    const p = await make('LECHE-1L', 'Leche', { barcode: '7701234567890' });

    for (const ref of [
      { productId: p.id },
      { sku: 'LECHE-1L' },
      { barcode: '7701234567890' },
    ]) {
      expect((await run((tx) => findProduct(tx, tenant, ref))).id).toBe(p.id);
    }
    // El lector a veces agrega espacios.
    expect(
      (
        await run((tx) =>
          findProduct(tx, tenant, { barcode: ' 7701234567890 ' }),
        )
      ).id,
    ).toBe(p.id);
  });

  it('exige exactamente una referencia', async () => {
    const { tenant, run } = await catalog();
    await expect(
      run((tx) => findProduct(tx, tenant, {})),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(
      run((tx) => findProduct(tx, tenant, { sku: 'A', barcode: 'B' })),
    ).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
  });

  it('no encontrado → PRODUCT_NOT_FOUND, y no cruza comercios', async () => {
    const a = await catalog();
    const b = await catalog();
    await a.make('SOLO-A', 'Solo A', { barcode: '111' });
    await expect(
      b.run((tx) => findProduct(tx, b.tenant, { sku: 'SOLO-A' })),
    ).rejects.toMatchObject({
      code: 'PRODUCT_NOT_FOUND',
    });
    await expect(
      b.run((tx) => findProduct(tx, b.tenant, { barcode: '111' })),
    ).rejects.toMatchObject({
      code: 'PRODUCT_NOT_FOUND',
    });
    // Ni siquiera pasando el comercio ajeno: RLS lo oculta.
    await expect(
      b.run((tx) => findProduct(tx, a.tenant, { sku: 'SOLO-A' })),
    ).rejects.toMatchObject({
      code: 'PRODUCT_NOT_FOUND',
    });
  });
});

describe('listProducts', () => {
  it('busca por nombre, SKU y código de barras sin distinguir mayúsculas', async () => {
    const { tenant, run, make } = await catalog();
    await make('LECHE-1L', 'Leche entera', { barcode: '7701111' });
    await make('PAN-01', 'Pan tajado', { barcode: '7702222' });
    await make('ARROZ-5', 'Arroz Diana');
    const names = async (search: string) =>
      (await run((tx) => listProducts(tx, tenant, { search }))).items.map(
        (p) => p.name,
      );

    expect(await names('leche')).toEqual(['Leche entera']);
    expect(await names('pan-0')).toEqual(['Pan tajado']);
    expect(await names('7702')).toEqual(['Pan tajado']);
    expect(await names('DIANA')).toEqual(['Arroz Diana']);
    expect(await names('zzz')).toEqual([]);
  });

  it('trata % y _ como texto literal', async () => {
    const { tenant, run, make } = await catalog();
    await make('A-1', 'Descuento 50% extra');
    await make('A-2', 'Producto normal');
    const { items } = await run((tx) =>
      listProducts(tx, tenant, { search: '%' }),
    );
    expect(items.map((p) => p.sku)).toEqual(['A-1']);
    expect(
      (await run((tx) => listProducts(tx, tenant, { search: '_' }))).items,
    ).toEqual([]);
  });

  it('ordena por nombre, pagina y devuelve el total completo', async () => {
    const { tenant, run, make } = await catalog();
    for (const n of ['c', 'a', 'b', 'd']) await make(`S-${n}`, `Prod ${n}`);
    const page = await run((tx) =>
      listProducts(tx, tenant, { limit: 2, offset: 1 }),
    );
    expect(page.items.map((p) => p.name)).toEqual(['Prod b', 'Prod c']);
    expect(page.total).toBe(4);
  });

  it('filtra por estado e incluye el stock activo de cada producto', async () => {
    const { tenant, run, make } = await catalog();
    const a = await make('A', 'Con stock');
    const b = await make('B', 'Sin stock');
    await run((tx) =>
      receiveStock(tx, tenant, {
        pointOfSaleId: pos(tenant),
        productId: a.id,
        quantity: 4,
        unitCost: 1,
        today: TODAY,
      }),
    );
    await run((tx) =>
      receiveStock(tx, tenant, {
        pointOfSaleId: pos(tenant),
        productId: a.id,
        quantity: 6,
        unitCost: 2,
        today: TODAY,
      }),
    );
    await run((tx) => updateProduct(tx, tenant, b.id, { name: 'Sin stock' }));
    await run(async (tx) => {
      const { setProductActive } = await import('../../src');
      await setProductActive(tx, tenant, b.id, false);
    });

    const all = await run((tx) => listProducts(tx, tenant));
    expect(Object.fromEntries(all.items.map((p) => [p.sku, p.onHand]))).toEqual(
      { A: 10, B: 0 },
    );
    expect(
      (await run((tx) => listProducts(tx, tenant, { active: true }))).items.map(
        (p) => p.sku,
      ),
    ).toEqual(['A']);
    expect(
      (
        await run((tx) => listProducts(tx, tenant, { active: false }))
      ).items.map((p) => p.sku),
    ).toEqual(['B']);
  });

  it('un lote bloqueado no cuenta en el stock de la lista', async () => {
    const { tenant, run, make } = await catalog();
    const p = await make('A', 'A', { tracksLots: true });
    const { lot } = await run((tx) =>
      receiveStock(tx, tenant, {
        pointOfSaleId: pos(tenant),
        productId: p.id,
        quantity: 4,
        unitCost: 1,
        lotCode: 'X',
        today: TODAY,
      }),
    );
    await run((tx) => setLotBlocked(tx, tenant, lot.id, true));
    expect((await run((tx) => listProducts(tx, tenant))).items[0].onHand).toBe(
      0,
    );
  });
});

describe('updateProduct', () => {
  it('cambia solo los campos enviados y permite borrar barcode y descripción', async () => {
    const { tenant, run, make } = await catalog();
    const p = await make('A', 'Original', {
      barcode: '123',
      description: 'desc',
      attributes: { x: 1 },
    });

    const renamed = await run((tx) =>
      updateProduct(tx, tenant, p.id, { name: '  Nuevo  ' }),
    );
    expect(renamed).toMatchObject({
      name: 'Nuevo',
      sku: 'A',
      barcode: '123',
      description: 'desc',
      attributes: { x: 1 },
    });
    expect(renamed.updatedAt.getTime()).toBeGreaterThanOrEqual(
      p.updatedAt.getTime(),
    );

    const cleared = await run((tx) =>
      updateProduct(tx, tenant, p.id, { barcode: null, description: null }),
    );
    expect(cleared).toMatchObject({ barcode: null, description: null });
  });

  it('un cuerpo vacío no cambia nada', async () => {
    const { tenant, run, make } = await catalog();
    const p = await make('A', 'A');
    expect(await run((tx) => updateProduct(tx, tenant, p.id, {}))).toEqual(p);
  });

  it('rechaza SKU o barcode que ya usa otro producto; el propio no choca', async () => {
    const { tenant, run, make } = await catalog();
    await make('A', 'A', { barcode: '111' });
    const b = await make('B', 'B', { barcode: '222' });

    await expect(
      run((tx) => updateProduct(tx, tenant, b.id, { sku: 'A' })),
    ).rejects.toMatchObject({
      code: 'DUPLICATE_SKU',
    });
    await expect(
      run((tx) => updateProduct(tx, tenant, b.id, { barcode: '111' })),
    ).rejects.toMatchObject({
      code: 'DUPLICATE_BARCODE',
    });
    await expect(
      run((tx) =>
        updateProduct(tx, tenant, b.id, { sku: 'B', barcode: '222' }),
      ),
    ).resolves.toBeDefined();
  });

  it.each([{ sku: ' ' }, { name: '' }, { unit: ' ' }])(
    'rechaza %o',
    async (patch) => {
      const { tenant, run, make } = await catalog();
      const p = await make('A', 'A');
      await expect(
        run((tx) => updateProduct(tx, tenant, p.id, patch)),
      ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    },
  );

  it('producto inexistente → PRODUCT_NOT_FOUND', async () => {
    const { tenant, run } = await catalog();
    await expect(
      run((tx) =>
        updateProduct(tx, tenant, '00000000-0000-4000-8000-000000000000', {
          name: 'x',
        }),
      ),
    ).rejects.toMatchObject({ code: 'PRODUCT_NOT_FOUND' });
  });
});

describe('receiveStock con lotId (elegir un lote existente)', () => {
  async function withLot(flags: { tracksExpiration?: boolean } = {}) {
    const c = await catalog();
    const product = await c.make('P', 'P', flags);
    const first = await c.run((tx) =>
      receiveStock(tx, c.tenant, {
        pointOfSaleId: pos(c.tenant),
        productId: product.id,
        quantity: 10,
        unitCost: 100,
        expiresAt: '2027-03-01',
        today: TODAY,
      }),
    );
    const add = (input: object) =>
      c.run((tx) =>
        receiveStock(tx, c.tenant, {
          pointOfSaleId: pos(c.tenant),
          productId: product.id,
          today: TODAY,
          quantity: 5,
          ...input,
        }),
      );
    return { ...c, product, lot: first.lot, add };
  }

  it('suma al lote usando su costo y vencimiento, sin pedirlos de nuevo', async () => {
    const { add, lot } = await withLot();
    const result = await add({ lotId: lot.id });
    expect(result.lotCreated).toBe(false);
    expect(result.lot).toMatchObject({
      id: lot.id,
      currentQuantity: 15,
      initialQuantity: 15,
      unitCost: '100.0000',
    });
    expect(result.movement).toMatchObject({
      quantityDelta: 5,
      quantityAfter: 15,
      unitCost: '100.0000',
    });
  });

  it('si se indican costo o vencimiento distintos → LOT_CONFLICT', async () => {
    const { add, lot } = await withLot();
    await expect(add({ lotId: lot.id, unitCost: 120 })).rejects.toMatchObject({
      code: 'LOT_CONFLICT',
    });
    await expect(
      add({ lotId: lot.id, expiresAt: '2027-04-01' }),
    ).rejects.toMatchObject({ code: 'LOT_CONFLICT' });
    await expect(
      add({ lotId: lot.id, unitCost: 100, expiresAt: '2027-03-01' }),
    ).resolves.toBeDefined();
  });

  it('el lote debe ser del mismo producto y existir', async () => {
    const { add, lot, tenant, run, make } = await withLot();
    const other = await make('OTRO', 'Otro');
    await expect(
      run((tx) =>
        receiveStock(tx, tenant, {
          pointOfSaleId: pos(tenant),
          productId: other.id,
          quantity: 1,
          lotId: lot.id,
          today: TODAY,
        }),
      ),
    ).rejects.toMatchObject({ code: 'LOT_NOT_FOUND' });
    await expect(
      add({ lotId: '00000000-0000-4000-8000-000000000000' }),
    ).rejects.toMatchObject({
      code: 'LOT_NOT_FOUND',
    });
  });

  it('no se combina con lotCode, y sin lotId el costo sigue siendo obligatorio', async () => {
    const { add, lot } = await withLot();
    await expect(
      add({ lotId: lot.id, lotCode: lot.lotCode }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(add({})).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('no suma a un lote bloqueado ni a uno ya vencido', async () => {
    const { add, lot, tenant, run } = await withLot({ tracksExpiration: true });
    await expect(
      add({ lotId: lot.id, today: '2027-03-02' }),
    ).rejects.toMatchObject({ code: 'LOT_EXPIRED' });
    await run((tx) => setLotBlocked(tx, tenant, lot.id, true));
    await expect(add({ lotId: lot.id })).rejects.toMatchObject({
      code: 'LOT_BLOCKED',
    });
  });
});

describe('lockProducts', () => {
  it('devuelve solo productos del comercio, en orden de id', async () => {
    const { tenant, run, make } = await catalog();
    const ids = (
      await Promise.all([make('A', 'A'), make('B', 'B'), make('C', 'C')])
    ).map((p) => p.id);
    const locked = await run((tx) =>
      lockProducts(tx, tenant, [...ids].reverse()),
    );
    expect(locked.map((p) => p.id)).toEqual([...ids].sort());
    expect(await run((tx) => lockProducts(tx, tenant, []))).toEqual([]);
  });
});

it('un ingreso fallido no deja lote ni movimiento (rollback)', async () => {
  const { tenant, run, make } = await catalog();
  const p = await make('P', 'P', { tracksExpiration: true });
  await expect(
    run(async (tx) => {
      await receiveStock(tx, tenant, {
        pointOfSaleId: pos(tenant),
        productId: p.id,
        quantity: 3,
        unitCost: 1,
        expiresAt: '2027-01-01',
        today: TODAY,
      });
      await receiveStock(tx, tenant, {
        pointOfSaleId: pos(tenant),
        productId: p.id,
        quantity: 3,
        unitCost: 1,
        today: TODAY,
      }); // falta vencimiento
    }),
  ).rejects.toMatchObject({ code: 'EXPIRATION_REQUIRED' });
  expect(await rowCounts(tenant)).toEqual({ lots: 0, movements: 0 });
  expect(await run((tx) => listLots(tx, tenant, p.id))).toEqual([]);
  expect(
    await run((tx) => listMovements(tx, tenant, { productId: p.id })),
  ).toEqual([]);
});
