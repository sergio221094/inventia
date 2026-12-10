import { and, eq } from 'drizzle-orm';
import {
  adjustStock,
  createProduct,
  getProductStock,
  inventoryLots,
  issueStock,
  listLots,
  listMovements,
  receiveStock,
  setLotBlocked,
  type CreateProductInput,
  type ReceiveStockInput,
} from '../../src';
import {
  TODAY,
  closeAll,
  cleanup,
  inTenant,
  newTenant,
  pos,
  owner,
  rowCounts,
} from './support';

afterEach(cleanup);
afterAll(closeAll);

async function setup(product: Partial<CreateProductInput> = {}) {
  const tenant = await newTenant();
  const p = await inTenant(tenant, (tx) =>
    createProduct(tx, tenant, {
      sku: 'SKU-1',
      name: 'Producto',
      salePrice: 1_000_000,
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
  const lots = () =>
    inTenant(tenant, (tx) =>
      listLots(tx, tenant, p.id, { includeDepleted: true }),
    );
  const stock = () =>
    inTenant(tenant, (tx) => getProductStock(tx, tenant, p.id, TODAY));
  return { tenant, product: p, receive, lots, stock };
}

describe('entradas y resolución de lotes', () => {
  it('cada lote trae la fecha de ingreso de su primera entrada', async () => {
    const { receive, lots } = await setup();
    await receive({
      quantity: 5,
      unitCost: 100,
      lotCode: 'L-1',
      entryDate: '2026-12-01',
    });
    // Sumar al mismo lote después no cambia su fecha de ingreso.
    await receive({
      quantity: 3,
      unitCost: 100,
      lotCode: 'L-1',
      entryDate: '2026-12-05',
    });
    await receive({ quantity: 2, unitCost: 100, lotCode: 'L-2' });
    const byCode = Object.fromEntries(
      (await lots()).map((l) => [l.lotCode, l.entryDate]),
    );
    expect(byCode).toEqual({ 'L-1': '2026-12-01', 'L-2': TODAY });
  });

  it('la primera entrada crea el lote, genera su código y registra el movimiento', async () => {
    const { receive, lots } = await setup();
    const result = await receive({
      quantity: 10,
      unitCost: 2500.5,
      reference: 'FAC-1',
    });

    expect(result.lotCreated).toBe(true);
    expect(result.lot).toMatchObject({
      lotCode: 'LOT-20261209-001',
      initialQuantity: 10,
      currentQuantity: 10,
      unitCost: '2500.5000',
      status: 'active',
      expiresAt: null,
    });
    expect(result.movement).toMatchObject({
      type: 'entry',
      quantityDelta: 10,
      quantityAfter: 10,
      unitCost: '2500.5000',
      reference: 'FAC-1',
      lotId: result.lot.id,
    });
    expect(await lots()).toHaveLength(1);
  });

  it('mismo código, mismo costo y vencimiento: suma al lote existente', async () => {
    const { receive, lots, tenant } = await setup({
      tracksLots: true,
      tracksExpiration: true,
    });
    const first = await receive({
      quantity: 10,
      unitCost: 100,
      lotCode: 'A1',
      expiresAt: '2027-03-01',
    });
    const second = await receive({
      quantity: 5,
      unitCost: 100,
      lotCode: 'A1',
      expiresAt: '2027-03-01',
    });

    expect(second.lotCreated).toBe(false);
    expect(second.lot.id).toBe(first.lot.id);
    expect(second.lot).toMatchObject({
      initialQuantity: 15,
      currentQuantity: 15,
    });
    expect(second.movement.quantityAfter).toBe(15);
    expect(await lots()).toHaveLength(1);
    expect(
      await inTenant(tenant, (tx) =>
        listMovements(tx, tenant, { lotId: first.lot.id }),
      ),
    ).toHaveLength(2);
  });

  it('mismo código con otro costo → LOT_CONFLICT y no cambia nada', async () => {
    const { receive, lots, tenant } = await setup({ tracksLots: true });
    await receive({ quantity: 10, unitCost: 100, lotCode: 'A1' });

    await expect(
      receive({ quantity: 5, unitCost: 120, lotCode: 'A1' }),
    ).rejects.toMatchObject({
      code: 'LOT_CONFLICT',
    });
    expect((await lots())[0]).toMatchObject({
      currentQuantity: 10,
      unitCost: '100.0000',
    });
    expect(await rowCounts(tenant)).toEqual({ lots: 1, movements: 1 });
  });

  it('mismo código con otro vencimiento → LOT_CONFLICT', async () => {
    const { receive } = await setup({
      tracksLots: true,
      tracksExpiration: true,
    });
    await receive({
      quantity: 10,
      unitCost: 100,
      lotCode: 'A1',
      expiresAt: '2027-03-01',
    });
    await expect(
      receive({
        quantity: 5,
        unitCost: 100,
        lotCode: 'A1',
        expiresAt: '2027-04-01',
      }),
    ).rejects.toMatchObject({ code: 'LOT_CONFLICT' });
  });

  it('sin código: misma tanda (costo y vencimiento) reutiliza el lote', async () => {
    const { receive, lots } = await setup();
    const a = await receive({
      quantity: 10,
      unitCost: 100,
      expiresAt: '2027-03-01',
    });
    const b = await receive({
      quantity: 4,
      unitCost: 100,
      expiresAt: '2027-03-01',
    });
    expect(b.lotCreated).toBe(false);
    expect(b.lot.id).toBe(a.lot.id);
    expect(await lots()).toHaveLength(1);
  });

  it('sin código: otro costo u otro vencimiento crean lotes separados', async () => {
    const { receive, lots, stock } = await setup();
    await receive({ quantity: 10, unitCost: 100, expiresAt: '2027-03-01' });
    const otherCost = await receive({
      quantity: 10,
      unitCost: 110,
      expiresAt: '2027-03-01',
    });
    const otherExpiry = await receive({
      quantity: 10,
      unitCost: 100,
      expiresAt: '2027-05-01',
    });

    expect(otherCost.lotCreated).toBe(true);
    expect(otherExpiry.lotCreated).toBe(true);
    const all = await lots();
    expect(all.map((l) => l.lotCode)).toEqual(
      expect.arrayContaining([
        'LOT-20261209-001',
        'LOT-20261209-002',
        'LOT-20261209-003',
      ]),
    );
    expect(all.map((l) => l.unitCost).sort()).toEqual([
      '100.0000',
      '100.0000',
      '110.0000',
    ]);
    // El stock total es la suma de los lotes, cada uno con su costo.
    expect((await stock()).onHand).toBe(30);
  });

  it('un lote agotado no se reutiliza sin código: la nueva tanda abre otro lote', async () => {
    const { receive, lots, tenant, product } = await setup();
    const first = await receive({ quantity: 3, unitCost: 100 });
    await inTenant(tenant, (tx) =>
      issueStock(tx, tenant, {
        pointOfSaleId: pos(tenant),
        productId: product.id,
        quantity: 3,
        today: TODAY,
      }),
    );

    const again = await receive({ quantity: 3, unitCost: 100 });
    expect(again.lotCreated).toBe(true);
    expect(again.lot.id).not.toBe(first.lot.id);
    expect(await lots()).toHaveLength(2);
  });

  it('un lote agotado se reabre si llega con su mismo código, costo y vencimiento', async () => {
    const { receive, tenant, product } = await setup({ tracksLots: true });
    const first = await receive({ quantity: 3, unitCost: 100, lotCode: 'Z9' });
    await inTenant(tenant, (tx) =>
      issueStock(tx, tenant, {
        pointOfSaleId: pos(tenant),
        productId: product.id,
        quantity: 3,
        today: TODAY,
      }),
    );

    const again = await receive({ quantity: 6, unitCost: 100, lotCode: 'Z9' });
    expect(again.lotCreated).toBe(false);
    expect(again.lot).toMatchObject({
      id: first.lot.id,
      status: 'active',
      currentQuantity: 6,
      initialQuantity: 9,
    });
  });

  it('un lote bloqueado no acepta entradas', async () => {
    const { receive, tenant } = await setup({ tracksLots: true });
    const { lot } = await receive({
      quantity: 3,
      unitCost: 100,
      lotCode: 'B1',
    });
    await inTenant(tenant, (tx) => setLotBlocked(tx, tenant, lot.id, true));
    await expect(
      receive({ quantity: 1, unitCost: 100, lotCode: 'B1' }),
    ).rejects.toMatchObject({
      code: 'LOT_BLOCKED',
    });
  });

  describe('casos borde de validación', () => {
    it('producto con vencimiento exige fecha de vencimiento', async () => {
      const { receive, tenant } = await setup({ tracksExpiration: true });
      await expect(
        receive({ quantity: 5, unitCost: 10 }),
      ).rejects.toMatchObject({
        code: 'EXPIRATION_REQUIRED',
      });
      await expect(
        receive({ quantity: 5, unitCost: 10, expiresAt: null }),
      ).rejects.toMatchObject({
        code: 'EXPIRATION_REQUIRED',
      });
      expect(await rowCounts(tenant)).toEqual({ lots: 0, movements: 0 });
    });

    it('producto con lotes exige código de lote', async () => {
      const { receive } = await setup({ tracksLots: true });
      await expect(
        receive({ quantity: 5, unitCost: 10 }),
      ).rejects.toMatchObject({ code: 'LOT_CODE_REQUIRED' });
      await expect(
        receive({ quantity: 5, unitCost: 10, lotCode: '  ' }),
      ).rejects.toMatchObject({
        code: 'LOT_CODE_REQUIRED',
      });
    });

    it('no recibe mercancía ya vencida', async () => {
      const { receive } = await setup({ tracksExpiration: true });
      await expect(
        receive({ quantity: 5, unitCost: 10, expiresAt: '2026-12-08' }),
      ).rejects.toMatchObject({
        code: 'LOT_EXPIRED',
      });
      // El mismo día de hoy aún es válido.
      await expect(
        receive({ quantity: 5, unitCost: 10, expiresAt: TODAY }),
      ).resolves.toBeDefined();
    });

    it('vencimiento anterior a la fabricación es inválido', async () => {
      const { receive } = await setup();
      await expect(
        receive({
          quantity: 5,
          unitCost: 10,
          manufacturedAt: '2027-02-01',
          expiresAt: '2027-01-01',
        }),
      ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    });

    it.each([
      ['cantidad 0', { quantity: 0, unitCost: 1 }],
      ['cantidad negativa', { quantity: -3, unitCost: 1 }],
      ['cantidad decimal', { quantity: 1.5, unitCost: 1 }],
      ['costo negativo', { quantity: 1, unitCost: -1 }],
      ['costo NaN', { quantity: 1, unitCost: NaN }],
      [
        'fecha mal formada',
        { quantity: 1, unitCost: 1, expiresAt: '01/03/2027' },
      ],
      [
        'fecha imposible',
        { quantity: 1, unitCost: 1, expiresAt: '2027-02-31' },
      ],
    ])('rechaza %s', async (_label, input) => {
      const { receive } = await setup();
      await expect(receive(input)).rejects.toMatchObject({
        code: 'INVALID_INPUT',
      });
    });

    it('acepta costo 0 (mercancía de obsequio)', async () => {
      const { receive } = await setup();
      const { lot } = await receive({ quantity: 2, unitCost: 0 });
      expect(lot.unitCost).toBe('0.0000');
    });

    it('un producto de otro comercio no existe para este (RLS)', async () => {
      const a = await setup();
      const b = await newTenant();
      await expect(
        inTenant(b, (tx) =>
          receiveStock(tx, b, {
            pointOfSaleId: pos(b),
            productId: a.product.id,
            quantity: 1,
            unitCost: 1,
            today: TODAY,
          }),
        ),
      ).rejects.toMatchObject({ code: 'PRODUCT_NOT_FOUND' });
    });
  });

  it('dos entradas simultáneas de la misma tanda no duplican el lote', async () => {
    const { receive, lots, stock } = await setup();
    await Promise.all([
      receive({ quantity: 10, unitCost: 100, expiresAt: '2027-03-01' }),
      receive({ quantity: 20, unitCost: 100, expiresAt: '2027-03-01' }),
      receive({ quantity: 30, unitCost: 100, expiresAt: '2027-03-01' }),
    ]);
    const all = await lots();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ initialQuantity: 60, currentQuantity: 60 });
    expect((await stock()).onHand).toBe(60);
  });

  it('el costo del lote no cambia al sumar unidades ni al ajustar', async () => {
    const { receive, tenant } = await setup({ tracksLots: true });
    const { lot } = await receive({
      quantity: 10,
      unitCost: 100,
      lotCode: 'C1',
    });
    await receive({ quantity: 5, unitCost: 100, lotCode: 'C1' });
    await inTenant(tenant, (tx) =>
      adjustStock(tx, tenant, { lotId: lot.id, delta: -2, reason: 'merma' }),
    );
    const [row] = await owner.db
      .select()
      .from(inventoryLots)
      .where(and(eq(inventoryLots.id, lot.id)));
    expect(row.unitCost).toBe('100.0000');
  });
});
