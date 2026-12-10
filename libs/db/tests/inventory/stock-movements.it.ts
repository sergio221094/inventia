import { sql } from 'drizzle-orm';
import {
  adjustStock,
  createProduct,
  getProductStock,
  issueStock,
  listLots,
  listMovements,
  products,
  receiveStock,
  setLotBlocked,
  stockMovements,
  updateLotDetails,
} from '../../src';
import {
  TODAY,
  app,
  cleanup,
  closeAll,
  inTenant,
  newTenant,
  pos,
  owner,
  rowCounts,
  violatedConstraint,
} from './support';

afterEach(cleanup);
afterAll(closeAll);

async function setup(
  flags: { tracksExpiration?: boolean; tracksLots?: boolean } = {},
) {
  const tenant = await newTenant();
  const product = await inTenant(tenant, (tx) =>
    createProduct(tx, tenant, { sku: 'SKU-1', name: 'Producto', salePrice: 1_000_000, ...flags }),
  );
  const run = <T>(work: Parameters<typeof inTenant<T>>[1]) =>
    inTenant(tenant, work);
  const receive = (
    quantity: number,
    unitCost: number,
    extra: { expiresAt?: string | null; lotCode?: string; today?: string } = {},
  ) =>
    run((tx) =>
      receiveStock(tx, tenant, {
        pointOfSaleId: pos(tenant),
        productId: product.id,
        quantity,
        unitCost,
        today: TODAY,
        ...extra,
      }),
    );
  const issue = (
    quantity: number,
    extra: { lotId?: string; today?: string } = {},
  ) =>
    run((tx) =>
      issueStock(tx, tenant, {
        pointOfSaleId: pos(tenant),
        productId: product.id,
        quantity,
        today: TODAY,
        ...extra,
      }),
    );
  const stock = (today = TODAY) =>
    run((tx) => getProductStock(tx, tenant, product.id, today));
  const lots = () =>
    run((tx) => listLots(tx, tenant, product.id, { includeDepleted: true }));
  return { tenant, product, run, receive, issue, stock, lots };
}

describe('cálculo de stock', () => {
  it('suma los lotes activos de distinto costo y vencimiento', async () => {
    const { receive, stock } = await setup();
    await receive(10, 100, { expiresAt: '2027-03-01' });
    await receive(5, 120, { expiresAt: '2027-03-01' });
    await receive(7, 100);
    expect(await stock()).toEqual({
      onHand: 22,
      expired: 0,
      available: 22,
      blocked: 0,
      activeLots: 3,
    });
  });

  it('los lotes agotados no suman y se conservan para trazabilidad', async () => {
    const { receive, issue, stock, lots } = await setup();
    await receive(4, 100, { expiresAt: '2027-03-01' });
    await receive(6, 150, { expiresAt: '2027-06-01' });
    await issue(4);

    expect(await stock()).toMatchObject({ onHand: 6, activeLots: 1 });
    const all = await lots();
    expect(all).toHaveLength(2);
    expect(all.find((l) => l.unitCost === '100.0000')).toMatchObject({
      currentQuantity: 0,
      status: 'depleted',
    });
  });

  it('separa lo vencido de lo disponible', async () => {
    const { receive, stock } = await setup();
    await receive(10, 100, { expiresAt: '2026-12-15', today: '2026-12-01' });
    await receive(5, 100, { expiresAt: '2027-03-01' });
    expect(await stock('2026-12-10')).toMatchObject({
      onHand: 15,
      expired: 0,
      available: 15,
    });
    expect(await stock('2026-12-16')).toMatchObject({
      onHand: 15,
      expired: 10,
      available: 5,
    });
    // El día del vencimiento todavía se puede vender.
    expect(await stock('2026-12-15')).toMatchObject({ expired: 0 });
  });

  it('los lotes bloqueados salen del stock activo y se reportan aparte', async () => {
    const { receive, run, tenant, stock } = await setup({ tracksLots: true });
    const a = await receive(10, 100, { lotCode: 'A' });
    await receive(5, 100, { lotCode: 'B' });
    await run((tx) => setLotBlocked(tx, tenant, a.lot.id, true));
    expect(await stock()).toMatchObject({
      onHand: 5,
      blocked: 10,
      activeLots: 1,
    });

    await run((tx) => setLotBlocked(tx, tenant, a.lot.id, false));
    expect(await stock()).toMatchObject({ onHand: 15, blocked: 0 });
  });

  it('producto inexistente → PRODUCT_NOT_FOUND', async () => {
    const tenant = await newTenant();
    await expect(
      inTenant(tenant, (tx) =>
        getProductStock(tx, tenant, '00000000-0000-4000-8000-000000000000'),
      ),
    ).rejects.toMatchObject({ code: 'PRODUCT_NOT_FOUND' });
  });
});

describe('ajustes', () => {
  it('registra ajustes positivos y negativos con motivo y saldo resultante', async () => {
    const { receive, run, tenant, stock } = await setup();
    const { lot } = await receive(10, 100);
    const down = await run((tx) =>
      adjustStock(tx, tenant, {
        lotId: lot.id,
        delta: -3,
        reason: 'Conteo físico',
      }),
    );
    const up = await run((tx) =>
      adjustStock(tx, tenant, { lotId: lot.id, delta: 5, reason: 'Hallazgo' }),
    );

    expect(down.movement).toMatchObject({
      type: 'adjustment',
      quantityDelta: -3,
      quantityAfter: 7,
      reason: 'Conteo físico',
    });
    expect(up.movement).toMatchObject({ quantityDelta: 5, quantityAfter: 12 });
    expect((await stock()).onHand).toBe(12);
  });

  it('exige motivo y cantidad distinta de 0', async () => {
    const { receive, run, tenant } = await setup();
    const { lot } = await receive(10, 100);
    await expect(
      run((tx) =>
        adjustStock(tx, tenant, { lotId: lot.id, delta: -1, reason: '  ' }),
      ),
    ).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    await expect(
      run((tx) =>
        adjustStock(tx, tenant, { lotId: lot.id, delta: 0, reason: 'x' }),
      ),
    ).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
  });

  it('no deja el lote en negativo', async () => {
    const { receive, run, tenant, lots } = await setup();
    const { lot } = await receive(2, 100);
    await expect(
      run((tx) =>
        adjustStock(tx, tenant, { lotId: lot.id, delta: -3, reason: 'x' }),
      ),
    ).rejects.toMatchObject({
      code: 'INSUFFICIENT_STOCK',
    });
    expect((await lots())[0].currentQuantity).toBe(2);
  });

  it('al llegar a 0 el lote queda agotado (no se borra) y revive con una entrada positiva', async () => {
    const { receive, run, tenant, lots, stock } = await setup();
    const { lot } = await receive(2, 100);
    const { lot: zero } = await run((tx) =>
      adjustStock(tx, tenant, { lotId: lot.id, delta: -2, reason: 'merma' }),
    );
    expect(zero).toMatchObject({ currentQuantity: 0, status: 'depleted' });
    expect((await stock()).onHand).toBe(0);
    expect(await lots()).toHaveLength(1);

    const { lot: revived } = await run((tx) =>
      adjustStock(tx, tenant, { lotId: lot.id, delta: 4, reason: 'recuento' }),
    );
    expect(revived).toMatchObject({ currentQuantity: 4, status: 'active' });
  });

  it('lote inexistente → LOT_NOT_FOUND', async () => {
    const { run, tenant } = await setup();
    await expect(
      run((tx) =>
        adjustStock(tx, tenant, {
          lotId: '00000000-0000-4000-8000-000000000000',
          delta: 1,
          reason: 'x',
        }),
      ),
    ).rejects.toMatchObject({ code: 'LOT_NOT_FOUND' });
  });
});

describe('salidas (FEFO)', () => {
  it('descuenta primero del lote que vence antes, deja los sin vencimiento al final', async () => {
    const { receive, issue, lots } = await setup();
    await receive(5, 100); // sin vencimiento
    await receive(5, 110, { expiresAt: '2027-06-01' });
    await receive(5, 120, { expiresAt: '2027-02-01' });

    const { movements } = await issue(7);
    expect(movements.map((m) => [m.unitCost, m.quantityDelta])).toEqual([
      ['120.0000', -5], // vence 2027-02
      ['110.0000', -2], // vence 2027-06
    ]);
    const byCost = Object.fromEntries(
      (await lots()).map((l) => [l.unitCost, l.currentQuantity]),
    );
    expect(byCost).toEqual({ '120.0000': 0, '110.0000': 3, '100.0000': 5 });
  });

  it('cada movimiento conserva el costo de su lote (trazabilidad de costo)', async () => {
    const { receive, issue } = await setup();
    await receive(2, 100, { expiresAt: '2027-02-01' });
    await receive(2, 300, { expiresAt: '2027-03-01' });
    const { movements } = await issue(3);
    expect(movements.map((m) => m.unitCost)).toEqual(['100.0000', '300.0000']);
  });

  it('nunca toma de lotes vencidos ni bloqueados', async () => {
    const { receive, issue, run, tenant, stock } = await setup({
      tracksLots: true,
    });
    await receive(10, 100, {
      lotCode: 'OLD',
      expiresAt: '2026-12-10',
      today: '2026-12-01',
    });
    const blocked = await receive(10, 100, {
      lotCode: 'BLK',
      expiresAt: '2027-02-01',
    });
    await receive(3, 100, { lotCode: 'OK', expiresAt: '2027-03-01' });
    await run((tx) => setLotBlocked(tx, tenant, blocked.lot.id, true));

    await expect(issue(4, { today: '2026-12-20' })).rejects.toMatchObject({
      code: 'INSUFFICIENT_STOCK',
    });
    const { movements } = await issue(3, { today: '2026-12-20' });
    expect(movements).toHaveLength(1);
    expect((await stock('2026-12-20')).available).toBe(0);
  });

  it('es todo o nada: si no alcanza no descuenta ningún lote', async () => {
    const { receive, issue, tenant, stock } = await setup();
    await receive(3, 100, { expiresAt: '2027-02-01' });
    await receive(3, 110, { expiresAt: '2027-03-01' });
    const before = await rowCounts(tenant);

    await expect(issue(7)).rejects.toMatchObject({
      code: 'INSUFFICIENT_STOCK',
    });
    expect((await stock()).onHand).toBe(6);
    expect(await rowCounts(tenant)).toEqual(before);
  });

  it('permite elegir un lote concreto y valida su estado', async () => {
    const { receive, issue, run, tenant } = await setup({ tracksLots: true });
    const a = await receive(5, 100, { lotCode: 'A', expiresAt: '2027-02-01' });
    const b = await receive(5, 100, { lotCode: 'B', expiresAt: '2027-03-01' });

    const { movements } = await issue(2, { lotId: b.lot.id });
    expect(movements).toHaveLength(1);
    expect(movements[0].lotId).toBe(b.lot.id);

    await expect(issue(9, { lotId: b.lot.id })).rejects.toMatchObject({
      code: 'INSUFFICIENT_STOCK',
    });
    await expect(
      issue(1, { lotId: a.lot.id, today: '2027-02-02' }),
    ).rejects.toMatchObject({ code: 'LOT_EXPIRED' });
    await run((tx) => setLotBlocked(tx, tenant, a.lot.id, true));
    await expect(issue(1, { lotId: a.lot.id })).rejects.toMatchObject({
      code: 'LOT_BLOCKED',
    });
  });

  it.each([0, -1, 1.5])('rechaza cantidad %p', async (quantity) => {
    const { receive, issue } = await setup();
    await receive(5, 100);
    await expect(issue(quantity)).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
  });

  it('dos salidas simultáneas no venden de más', async () => {
    const { receive, issue, stock } = await setup();
    await receive(5, 100);
    const results = await Promise.allSettled([issue(3), issue(3)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const failed = results.find(
      (r) => r.status === 'rejected',
    ) as PromiseRejectedResult;
    expect(failed.reason).toMatchObject({ code: 'INSUFFICIENT_STOCK' });
    expect((await stock()).onHand).toBe(2);
  });
});

describe('edición y bloqueo de lotes', () => {
  it('corrige vencimiento y atributos sin tocar costo ni cantidades', async () => {
    const { receive, run, tenant } = await setup({ tracksExpiration: true });
    const { lot } = await receive(10, 100, { expiresAt: '2027-03-01' });
    const updated = await run((tx) =>
      updateLotDetails(tx, tenant, lot.id, {
        expiresAt: '2027-04-01',
        attributes: { proveedor: 'ACME' },
      }),
    );
    expect(updated).toMatchObject({
      expiresAt: '2027-04-01',
      attributes: { proveedor: 'ACME' },
      unitCost: '100.0000',
      currentQuantity: 10,
      initialQuantity: 10,
    });
  });

  it('no permite quitar el vencimiento si el producto lo exige', async () => {
    const { receive, run, tenant } = await setup({ tracksExpiration: true });
    const { lot } = await receive(10, 100, { expiresAt: '2027-03-01' });
    await expect(
      run((tx) => updateLotDetails(tx, tenant, lot.id, { expiresAt: null })),
    ).rejects.toMatchObject({
      code: 'EXPIRATION_REQUIRED',
    });
  });

  it('no se bloquea un lote agotado', async () => {
    const { receive, issue, run, tenant } = await setup();
    const { lot } = await receive(1, 100);
    await issue(1);
    await expect(
      run((tx) => setLotBlocked(tx, tenant, lot.id, true)),
    ).rejects.toMatchObject({ code: 'LOT_DEPLETED' });
  });

  it('un lote bloqueado que se descuenta a 0 pasa a agotado', async () => {
    const { receive, run, tenant, lots } = await setup();
    const { lot } = await receive(2, 100);
    await run((tx) => setLotBlocked(tx, tenant, lot.id, true));
    await run((tx) =>
      adjustStock(tx, tenant, {
        lotId: lot.id,
        delta: -2,
        reason: 'retiro del proveedor',
      }),
    );
    expect((await lots())[0]).toMatchObject({
      status: 'depleted',
      currentQuantity: 0,
    });
  });
});

describe('registro transaccional de movimientos', () => {
  it('si algo falla después de la entrada, se revierten lote y movimiento', async () => {
    const { tenant, product } = await setup();
    await expect(
      inTenant(tenant, async (tx) => {
        await receiveStock(tx, tenant, {
          pointOfSaleId: pos(tenant),
          productId: product.id,
          quantity: 10,
          unitCost: 100,
          today: TODAY,
        });
        throw new Error('falló un paso posterior');
      }),
    ).rejects.toThrow('falló un paso posterior');
    expect(await rowCounts(tenant)).toEqual({ lots: 0, movements: 0 });
  });

  it('una salida que reparte entre lotes y falla a medias no deja descuentos parciales', async () => {
    const { receive, issue, tenant, product, stock } = await setup();
    await receive(3, 100, { expiresAt: '2027-02-01' });
    await receive(3, 110, { expiresAt: '2027-03-01' });
    const before = await rowCounts(tenant);

    await expect(
      inTenant(tenant, async (tx) => {
        await issueStock(tx, tenant, {
          pointOfSaleId: pos(tenant),
          productId: product.id,
          quantity: 5,
          today: TODAY,
        });
        await issueStock(tx, tenant, {
          pointOfSaleId: pos(tenant),
          productId: product.id,
          quantity: 5,
          today: TODAY,
        }); // no alcanza
      }),
    ).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK' });
    expect((await stock()).onHand).toBe(6);
    expect(await rowCounts(tenant)).toEqual(before);
    await expect(issue(1)).resolves.toBeDefined();
  });

  it('invariante: el saldo de cada lote es la suma de sus movimientos', async () => {
    const { receive, issue, run, tenant, product, lots } = await setup({
      tracksLots: true,
    });
    const a = await receive(10, 100, { lotCode: 'A', expiresAt: '2027-02-01' });
    await receive(5, 100, { lotCode: 'A', expiresAt: '2027-02-01' });
    await receive(8, 150, { lotCode: 'B', expiresAt: '2027-05-01' });
    await issue(12);
    await run((tx) =>
      adjustStock(tx, tenant, { lotId: a.lot.id, delta: -1, reason: 'merma' }),
    );
    await issue(3);

    const movements = await run((tx) =>
      listMovements(tx, tenant, { productId: product.id }),
    );
    for (const lot of await lots()) {
      const own = movements.filter((m) => m.lotId === lot.id);
      expect(own.reduce((s, m) => s + m.quantityDelta, 0)).toBe(
        lot.currentQuantity,
      );
      expect(own[own.length - 1].quantityAfter).toBe(lot.currentQuantity);
      expect(
        own
          .filter((m) => m.type === 'entry')
          .reduce((s, m) => s + m.quantityDelta, 0),
      ).toBe(lot.initialQuantity);
    }
  });
});

describe('restricciones y permisos en la base de datos', () => {
  it('rechaza un lote activo con 0 unidades y un lote agotado con unidades', async () => {
    const { receive, tenant, product } = await setup();
    const { lot } = await receive(5, 100);
    const bad1 = await violatedConstraint(
      owner.db.execute(
        sql`UPDATE inventory_lots SET current_quantity = 0 WHERE id = ${lot.id}`,
      ),
    );
    const bad2 = await violatedConstraint(
      owner.db.execute(
        sql`UPDATE inventory_lots SET status = 'depleted' WHERE id = ${lot.id}`,
      ),
    );
    const bad3 = await violatedConstraint(
      owner.db.execute(
        sql`UPDATE inventory_lots SET current_quantity = -1, status = 'active' WHERE id = ${lot.id}`,
      ),
    );
    expect([bad1.constraint, bad2.constraint, bad3.constraint]).toEqual([
      'inventory_lots_depleted_ck',
      'inventory_lots_depleted_ck',
      'inventory_lots_current_qty_ck',
    ]);
    expect(tenant && product).toBeTruthy();
  });

  it('rechaza costo negativo, cantidad inicial 0 y vencimiento anterior a fabricación', async () => {
    const { tenant, product } = await setup();
    const insert = (
      qty: number,
      cost: number,
      mfg: string | null,
      exp: string | null,
      code: string,
    ) =>
      violatedConstraint(
        owner.db.execute(sql`INSERT INTO inventory_lots
          (tenant_id, product_id, point_of_sale_id, lot_code, initial_quantity, current_quantity, unit_cost, manufactured_at, expires_at)
          VALUES (${tenant}, ${product.id}, ${pos(tenant)}, ${code}, ${qty}, ${Math.max(qty, 1)}, ${cost}, ${mfg}::date, ${exp}::date)`),
      );
    expect((await insert(5, -1, null, null, 'c1')).constraint).toBe(
      'inventory_lots_cost_ck',
    );
    expect((await insert(0, 1, null, null, 'c2')).constraint).toBe(
      'inventory_lots_initial_qty_ck',
    );
    expect(
      (await insert(5, 1, '2027-02-01', '2027-01-01', 'c3')).constraint,
    ).toBe('inventory_lots_dates_ck');
  });

  it('rechaza dos lotes con el mismo código para el mismo producto', async () => {
    const { receive, tenant, product } = await setup({ tracksLots: true });
    await receive(5, 100, { lotCode: 'DUP' });
    const result = await violatedConstraint(
      owner.db.execute(sql`INSERT INTO inventory_lots
        (tenant_id, product_id, point_of_sale_id, lot_code, initial_quantity, current_quantity, unit_cost)
        VALUES (${tenant}, ${product.id}, ${pos(tenant)}, 'DUP', 1, 1, 1)`),
    );
    expect(result.constraint).toBe('inventory_lots_product_code_uq');
  });

  it('los movimientos validan signo, motivo y pertenencia al comercio', async () => {
    const { receive, tenant, product } = await setup();
    const other = await newTenant();
    const { lot } = await receive(5, 100);
    const insert = (
      t: string,
      type: string,
      delta: number,
      reason: string | null,
    ) =>
      violatedConstraint(
        owner.db.execute(sql`INSERT INTO stock_movements
          (tenant_id, product_id, point_of_sale_id, lot_id, type, quantity_delta, quantity_after, unit_cost, reason)
          VALUES (${t}, ${product.id}, ${pos(tenant)}, ${lot.id}, ${type}::stock_movement_type, ${delta}, 1, 1, ${reason})`),
      );
    expect((await insert(tenant, 'entry', -1, null)).constraint).toBe(
      'stock_movements_delta_ck',
    );
    expect((await insert(tenant, 'exit', 1, null)).constraint).toBe(
      'stock_movements_delta_ck',
    );
    expect((await insert(tenant, 'adjustment', 0, 'x')).constraint).toBe(
      'stock_movements_delta_ck',
    );
    expect((await insert(tenant, 'adjustment', 1, null)).constraint).toBe(
      'stock_movements_adjustment_reason_ck',
    );
    // Lote de un comercio, movimiento de otro: la llave compuesta lo impide.
    expect((await insert(other, 'entry', 1, null)).constraint).toBe(
      'stock_movements_lot_fk',
    );
  });

  it('la API no puede modificar ni borrar movimientos (bitácora inmutable)', async () => {
    const { receive, tenant } = await setup();
    await receive(5, 100);
    const update = await violatedConstraint(
      inTenant(tenant, (tx) =>
        tx.execute(sql`UPDATE stock_movements SET quantity_delta = 99`),
      ),
    );
    const del = await violatedConstraint(
      inTenant(tenant, (tx) => tx.execute(sql`DELETE FROM stock_movements`)),
    );
    expect([update.code, del.code]).toEqual(['42501', '42501']);
    expect((await rowCounts(tenant)).movements).toBe(1);
  });

  it('un comercio no ve ni modifica el inventario de otro (RLS)', async () => {
    const a = await setup();
    await a.receive(5, 100);
    const b = await newTenant();

    const seen = await inTenant(b, async (tx) => ({
      products: await tx.select().from(products),
      movements: await tx.select().from(stockMovements),
    }));
    expect(seen.products.filter((p) => p.tenantId === a.tenant)).toHaveLength(
      0,
    );
    expect(seen.movements.filter((m) => m.tenantId === a.tenant)).toHaveLength(
      0,
    );

    // Insertar con el comercio de otro choca con la política.
    const forged = await violatedConstraint(
      inTenant(b, (tx) =>
        tx
          .insert(products)
          .values({ tenantId: a.tenant, sku: 'HACK', name: 'x' }),
      ),
    );
    expect(forged.code).toBe('42501');
    expect(app).toBeDefined();
  });
});
