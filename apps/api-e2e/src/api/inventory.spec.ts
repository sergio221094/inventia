/**
 * Catálogo de productos e ingreso de existencias contra una API y una base
 * reales. Requiere migraciones aplicadas y el administrador global del seed
 * (SEED_ADMIN_*).
 */
import axios, { type AxiosResponse } from 'axios';

const run = Date.now().toString(36);
const password = 'Clave-de-prueba-123';
const FUTURE = '2030-06-30';
const FUTURE_2 = '2031-01-15';

const call = (method: string, url: string, token?: string, data?: unknown) =>
  axios.request({
    method,
    url: `/api${url}`,
    data,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    validateStatus: () => true,
  });

function expectStatus(res: AxiosResponse, status: number, message?: RegExp) {
  expect({ status: res.status, data: res.data }).toMatchObject({ status });
  if (message) expect(String(res.data.message)).toMatch(message);
  return res.data;
}

const login = (username: string, secret = password) =>
  call('post', '/auth/login', undefined, { username, password: secret });

describe('catálogo e ingreso de existencias', () => {
  let root: string;
  let admin: string; // administrador del comercio A
  let seller: string; // vendedor del comercio A
  let adminB: string; // administrador del comercio B
  const ids: Record<string, string> = {};

  let n = 0;
  /** SKU y barcode únicos por ejecución y por producto. */
  const unique = () => {
    n += 1;
    return {
      sku: `SKU-${run}-${n}`,
      barcode: `77${run}${n}`,
      // Alto a propósito: estas pruebas no son sobre el margen de ganancia.
      salePrice: 1_000_000,
    };
  };
  const createProduct = async (token: string, body: object = {}) =>
    expectStatus(
      await call('post', '/products', token, {
        name: 'Producto',
        ...unique(),
        ...body,
      }),
      201,
    );
  /** Sede por defecto de cada token: el comercio B usa la suya; los demás, la del A. */
  const defaultPos = (token: string) =>
    token === adminB ? ids['pos_b'] : ids['pos_a'];
  const receive = (token: string, body: object) =>
    call('post', '/stock/receipts', token, {
      pointOfSaleId: defaultPos(token),
      ...body,
    });
  const stockOf = async (productId: string) =>
    expectStatus(await call('get', `/products/${productId}`, admin), 200);

  beforeAll(async () => {
    root = expectStatus(
      await login(
        process.env['SEED_ADMIN_USERNAME'] as string,
        process.env['SEED_ADMIN_PASSWORD'],
      ),
      200,
    ).accessToken;

    for (const key of ['a', 'b']) {
      ids[`tenant_${key}`] = expectStatus(
        await call('post', '/tenants', root, {
          name: `Inventario ${key} ${run}`,
        }),
        201,
      ).id;
      expectStatus(
        await call('post', '/users', root, {
          role: 'tenant_admin',
          username: `inv.admin.${key}.${run}`,
          fullName: `Admin ${key}`,
          phone: '3001234567',
          password,
          tenantId: ids[`tenant_${key}`],
        }),
        201,
      );
      ids[`pos_${key}`] = expectStatus(
        await call(
          'post',
          `/tenants/${ids[`tenant_${key}`]}/points-of-sale`,
          root,
          {
            name: 'Sede principal',
          },
        ),
        201,
      ).id;
    }
    admin = expectStatus(await login(`inv.admin.a.${run}`), 200).accessToken;
    adminB = expectStatus(await login(`inv.admin.b.${run}`), 200).accessToken;
    expectStatus(
      await call('post', '/users', admin, {
        role: 'seller',
        username: `inv.seller.${run}`,
        fullName: 'Vendedor',
        phone: '3001234567',
        password,
      }),
      201,
    );
    seller = expectStatus(await login(`inv.seller.${run}`), 200).accessToken;
  });

  describe('productos', () => {
    it('exige token', async () => {
      expectStatus(await call('get', '/products'), 401);
      expectStatus(await call('post', '/stock/receipts', undefined, {}), 401);
    });

    it('crea un producto con valores por defecto y lo devuelve sin stock', async () => {
      const { sku, barcode } = unique();
      const product = expectStatus(
        await call('post', '/products', admin, {
          sku: `  ${sku} `,
          barcode,
          name: '  Leche entera 1L ',
          salePrice: 4500,
        }),
        201,
      );
      expect(product).toMatchObject({
        sku,
        barcode,
        name: 'Leche entera 1L',
        salePrice: '4500.00',
        unit: 'unit',
        tracksLots: false,
        tracksExpiration: false,
        attributes: {},
        active: true,
        tenantId: ids['tenant_a'],
      });
      expect(product).not.toHaveProperty('stock');
      const detail = await stockOf(product.id);
      expect(detail.stock).toEqual({
        onHand: 0,
        expired: 0,
        available: 0,
        blocked: 0,
        activeLots: 0,
      });
      expect(detail.lots).toEqual([]);
    });

    it('valida la entrada', async () => {
      // Todos con SKU único, para que el fallo sea el que se prueba.
      const check = async (body: object, message?: RegExp) =>
        expectStatus(
          await call('post', '/products', admin, {
            ...unique(),
            name: 'X',
            ...body,
          }),
          400,
          message,
        );
      await check({ sku: '   ' }, /SKU es obligatorio/);
      await check({ name: '' }, /nombre es obligatorio/);
      await check({ barcode: 'tiene espacios' }, /código de barras/);
      await check({ barcode: 'x'.repeat(65) }, /código de barras/);
      await check({ tracksLots: 'si' }, /tracksLots/);
      await check({ attributes: ['no', 'objeto'] }, /attributes/);
      await check(
        { attributes: { big: 'x'.repeat(5000) } },
        /demasiado grande/,
      );
      await check({ tenantId: 'no-uuid' }, /tenantId/);
      await check({ campoInventado: 1 }, /should not exist/);
      await check({ salePrice: undefined }, /valor de venta/);
      await check({ salePrice: 0 }, /mayor que 0/);
      await check({ salePrice: -5 }, /mayor que 0/);
      await check({ salePrice: 10.555 }, /2 decimales/);
      await check({ salePrice: '1000' }, /valor de venta/);
    });

    it('rechaza SKU y código de barras repetidos en el comercio, pero no en otro', async () => {
      const first = await createProduct(admin);
      expectStatus(
        await call('post', '/products', admin, {
          name: 'Otro',
          sku: first.sku,
          salePrice: 1000,
        }),
        409,
        /SKU/,
      );
      expectStatus(
        await call('post', '/products', admin, {
          name: 'Otro',
          sku: `${first.sku}-2`,
          barcode: first.barcode,
          salePrice: 1000,
        }),
        409,
        /código de barras/,
      );
      expectStatus(
        await call('post', '/products', adminB, {
          name: 'Mismo',
          sku: first.sku,
          barcode: first.barcode,
          salePrice: 1000,
        }),
        201,
      );
    });

    it('un vendedor puede consultar el catálogo pero no modificarlo', async () => {
      const product = await createProduct(admin);
      expectStatus(await call('get', '/products', seller), 200);
      expectStatus(await call('get', `/products/${product.id}`, seller), 200);
      expectStatus(
        await call('post', '/products', seller, { ...unique(), name: 'X' }),
        403,
      );
      expectStatus(
        await call('patch', `/products/${product.id}`, seller, { name: 'Y' }),
        403,
      );
      expectStatus(
        await call('patch', `/products/${product.id}/status`, seller, {
          active: false,
        }),
        403,
      );
    });

    describe('valor de venta', () => {
      it('se cambia solo con su endpoint y deja historial con el anterior y la fecha', async () => {
        const product = await createProduct(admin, { salePrice: 1000 });
        // Modificar el producto no acepta el valor de venta.
        expectStatus(
          await call('patch', `/products/${product.id}`, admin, {
            salePrice: 2000,
          }),
          400,
          /should not exist/,
        );
        const updated = expectStatus(
          await call('put', `/products/${product.id}/price`, admin, {
            salePrice: 1250.5,
            reason: '  Ajuste del proveedor ',
          }),
          200,
        );
        expect(updated.salePrice).toBe('1250.50');
        expectStatus(
          await call('put', `/products/${product.id}/price`, admin, {
            salePrice: 1250.5,
          }),
          409,
          /igual al actual/,
        );

        const history = expectStatus(
          await call('get', `/products/${product.id}/prices`, admin),
          200,
        );
        expect(history).toHaveLength(2);
        expect(history[0]).toMatchObject({
          salePrice: '1250.50',
          previousPrice: '1000.00',
          reason: 'Ajuste del proveedor',
        });
        expect(history[1]).toMatchObject({
          salePrice: '1000.00',
          previousPrice: null,
        });
        expect(typeof history[0].changedByName).toBe('string');
        expect(Date.parse(history[0].createdAt)).not.toBeNaN();
      });

      it('valida el nuevo valor', async () => {
        const product = await createProduct(admin);
        const check = async (body: object, message: RegExp) =>
          expectStatus(
            await call('put', `/products/${product.id}/price`, admin, body),
            400,
            message,
          );
        await check({}, /valor de venta/);
        await check({ salePrice: 0 }, /mayor que 0/);
        await check({ salePrice: 1.234 }, /2 decimales/);
        await check({ salePrice: 10, reason: 'x'.repeat(201) }, /reason/);
      });

      it('el vendedor ve el historial pero no cambia el valor; otro comercio no lo ve', async () => {
        const product = await createProduct(admin);
        expectStatus(
          await call('get', `/products/${product.id}/prices`, seller),
          200,
        );
        expectStatus(
          await call('put', `/products/${product.id}/price`, seller, {
            salePrice: 5,
          }),
          403,
        );
        expectStatus(
          await call('get', `/products/${product.id}/prices`, adminB),
          404,
        );
        expectStatus(
          await call('put', `/products/${product.id}/price`, adminB, {
            salePrice: 5,
          }),
          404,
        );
      });
    });

    it('el administrador global indica el comercio; el de comercio no puede salirse del suyo', async () => {
      expectStatus(
        await call('post', '/products', root, { ...unique(), name: 'X' }),
        400,
        /tenantId/,
      );
      expectStatus(await call('get', '/products', root), 400, /tenantId/);
      const created = expectStatus(
        await call('post', '/products', root, {
          ...unique(),
          name: 'Global',
          tenantId: ids['tenant_b'],
        }),
        201,
      );
      expect(created.tenantId).toBe(ids['tenant_b']);
      expectStatus(
        await call('post', '/products', root, {
          ...unique(),
          name: 'X',
          tenantId: '00000000-0000-4000-8000-000000000000',
        }),
        404,
      );
      expectStatus(
        await call('post', '/products', admin, {
          ...unique(),
          name: 'X',
          tenantId: ids['tenant_b'],
        }),
        403,
      );
      // El global consulta por id sin indicar comercio.
      expectStatus(await call('get', `/products/${created.id}`, root), 200);
    });

    describe('listado y búsqueda', () => {
      const tag = `busq${run}`;
      let milk: Record<string, string>;

      beforeAll(async () => {
        milk = await createProduct(admin, {
          name: `Leche ${tag}`,
          sku: `LCH-${tag}`,
          barcode: `7701${tag}`,
        });
        await createProduct(admin, { name: `Pan ${tag}`, sku: `PAN-${tag}` });
        const off = await createProduct(admin, {
          name: `Arroz ${tag}`,
          sku: `ARZ-${tag}`,
        });
        expectStatus(
          await call('patch', `/products/${off['id']}/status`, admin, {
            active: false,
          }),
          200,
        );
      });

      const search = async (query: string, token = admin) =>
        expectStatus(await call('get', `/products?${query}`, token), 200);

      it('busca por nombre, SKU y código de barras sin distinguir mayúsculas', async () => {
        expect(
          (await search(`search=LECHE ${tag}`)).items.map(
            (p: { sku: string }) => p.sku,
          ),
        ).toEqual([`LCH-${tag}`]);
        expect((await search(`search=lch-${tag}`)).total).toBe(1);
        expect((await search(`search=7701${tag}`)).items[0].id).toBe(
          milk['id'],
        );
      });

      it('pagina, ordena por nombre y filtra por estado', async () => {
        const page = await search(`search=${tag}&limit=2&offset=1`);
        expect(page).toMatchObject({ total: 3, limit: 2, offset: 1 });
        expect(page.items.map((p: { name: string }) => p.name)).toEqual([
          `Leche ${tag}`,
          `Pan ${tag}`,
        ]);
        expect(
          (await search(`search=${tag}&active=false`)).items.map(
            (p: { name: string }) => p.name,
          ),
        ).toEqual([`Arroz ${tag}`]);
        expect((await search(`search=${tag}&active=true`)).total).toBe(2);
      });

      it('cada producto trae su stock activo', async () => {
        expectStatus(
          await receive(admin, {
            sku: `LCH-${tag}`,
            quantity: 7,
            unitCost: 100,
          }),
          201,
        );
        expect((await search(`search=LCH-${tag}`)).items[0].onHand).toBe(7);
      });

      it('valida los parámetros', async () => {
        for (const query of [
          'limit=0',
          'limit=201',
          'limit=abc',
          'offset=-1',
          'active=quizas',
        ]) {
          expectStatus(await call('get', `/products?${query}`, admin), 400);
        }
      });

      it('cada comercio ve solo lo suyo', async () => {
        expect((await search(`search=${tag}`, adminB)).total).toBe(0);
      });
    });

    describe('resolver un producto escaneado', () => {
      it('por código (barcode o SKU), SKU o barcode', async () => {
        const { sku, barcode } = unique();
        const product = await createProduct(admin, { sku, barcode });
        for (const query of [
          `code=${barcode}`,
          `code=${sku}`,
          `sku=${sku}`,
          `barcode=${barcode}`,
        ]) {
          const found = expectStatus(
            await call('get', `/products/lookup?${query}`, admin),
            200,
          );
          expect(found).toMatchObject({
            id: product.id,
            stock: { onHand: 0 },
            lots: [],
          });
        }
        // El vendedor también puede consultar al escanear.
        expectStatus(
          await call('get', `/products/lookup?code=${barcode}`, seller),
          200,
        );
      });

      it('no encontrado → 404 y parámetros inválidos → 400', async () => {
        expectStatus(
          await call('get', '/products/lookup?code=NO-EXISTE', admin),
          404,
        );
        expectStatus(
          await call('get', '/products/lookup', admin),
          400,
          /exactamente uno/,
        );
        expectStatus(
          await call('get', '/products/lookup?sku=A&barcode=B', admin),
          400,
          /exactamente uno/,
        );
      });

      it('no cruza comercios', async () => {
        const { barcode } = unique();
        await createProduct(admin, { barcode });
        expectStatus(
          await call('get', `/products/lookup?code=${barcode}`, adminB),
          404,
        );
      });
    });

    it('detalle: id inválido → 400; inexistente o de otro comercio → 404', async () => {
      const product = await createProduct(admin);
      expectStatus(
        await call('get', '/products/no-es-uuid', admin),
        400,
        /UUID/,
      );
      expectStatus(
        await call(
          'get',
          '/products/00000000-0000-4000-8000-000000000000',
          admin,
        ),
        404,
      );
      expectStatus(await call('get', `/products/${product.id}`, adminB), 404);
      expectStatus(
        await call('patch', `/products/${product.id}`, adminB, {
          name: 'robo',
        }),
        404,
      );
    });

    it('actualiza solo lo enviado y permite borrar el código de barras', async () => {
      const product = await createProduct(admin, {
        description: 'desc',
        attributes: { a: 1 },
      });
      const updated = expectStatus(
        await call('patch', `/products/${product.id}`, admin, {
          name: ' Renombrado ',
          tracksLots: true,
        }),
        200,
      );
      expect(updated).toMatchObject({
        name: 'Renombrado',
        tracksLots: true,
        sku: product.sku,
        barcode: product.barcode,
        description: 'desc',
        attributes: { a: 1 },
      });
      expect(
        expectStatus(
          await call('patch', `/products/${product.id}`, admin, {
            barcode: null,
            description: null,
          }),
          200,
        ),
      ).toMatchObject({ barcode: null, description: null });
    });

    it('al actualizar valida y rechaza duplicados', async () => {
      const a = await createProduct(admin);
      const b = await createProduct(admin);
      expectStatus(
        await call('patch', `/products/${b.id}`, admin, { sku: a.sku }),
        409,
        /SKU/,
      );
      expectStatus(
        await call('patch', `/products/${b.id}`, admin, { barcode: a.barcode }),
        409,
        /código de barras/,
      );
      expectStatus(
        await call('patch', `/products/${b.id}`, admin, { name: null }),
        400,
      );
      expectStatus(
        await call('patch', `/products/${b.id}`, admin, { sku: '  ' }),
        400,
      );
      expectStatus(
        await call('patch', `/products/${b.id}`, admin, { stock: 99 }),
        400,
        /should not exist/,
      );
    });

    it('desactivar: no con existencias; sí en cero, y un inactivo no recibe ingresos', async () => {
      const withStock = await createProduct(admin);
      expectStatus(
        await receive(admin, {
          productId: withStock.id,
          quantity: 3,
          unitCost: 10,
        }),
        201,
      );
      expectStatus(
        await call('patch', `/products/${withStock.id}/status`, admin, {
          active: false,
        }),
        409,
        /existencias/,
      );

      const empty = await createProduct(admin);
      expect(
        expectStatus(
          await call('patch', `/products/${empty.id}/status`, admin, {
            active: false,
          }),
          200,
        ).active,
      ).toBe(false);
      expectStatus(
        await receive(admin, { productId: empty.id, quantity: 1, unitCost: 1 }),
        409,
        /inactivo/,
      );
      expect(
        expectStatus(
          await call('patch', `/products/${empty.id}/status`, admin, {
            active: true,
          }),
          200,
        ).active,
      ).toBe(true);
      expectStatus(
        await receive(admin, { productId: empty.id, quantity: 1, unitCost: 1 }),
        201,
      );
      expectStatus(
        await call('patch', `/products/${empty.id}/status`, admin, {
          active: 'no',
        }),
        400,
      );
    });
  });

  describe('ingreso de existencias (unitario)', () => {
    it('crea el lote, genera su código y registra el movimiento de entrada', async () => {
      const product = await createProduct(admin);
      const result = expectStatus(
        await receive(admin, {
          sku: product.sku,
          quantity: 10,
          unitCost: 2500.5,
          reference: 'FAC-1',
        }),
        201,
      );
      expect(result).toMatchObject({
        lotCreated: true,
        product: { id: product.id, sku: product.sku },
        lot: {
          currentQuantity: 10,
          initialQuantity: 10,
          unitCost: '2500.5000',
          status: 'active',
          expiresAt: null,
        },
        movement: {
          type: 'entry',
          quantityDelta: 10,
          quantityAfter: 10,
          unitCost: '2500.5000',
          reference: 'FAC-1',
        },
      });
      expect(result.lot.lotCode).toMatch(/^LOT-\d{8}-001$/);
      expect(result.movement.lotId).toBe(result.lot.id);
    });

    it('identifica el producto por id, SKU o código de barras', async () => {
      const product = await createProduct(admin);
      for (const ref of [
        { productId: product.id },
        { sku: product.sku },
        { barcode: product.barcode },
      ]) {
        const res = expectStatus(
          await receive(admin, { ...ref, quantity: 1, unitCost: 5 }),
          201,
        );
        expect(res.product.id).toBe(product.id);
      }
      expect((await stockOf(product.id)).stock.onHand).toBe(3);
    });

    it('misma tanda (costo y vencimiento) suma al lote; otro costo u otro vencimiento abre lotes separados', async () => {
      const product = await createProduct(admin);
      const post = (body: object) =>
        receive(admin, { sku: product.sku, ...body });
      const a = expectStatus(
        await post({ quantity: 10, unitCost: 100, expirationDate: FUTURE }),
        201,
      );
      const same = expectStatus(
        await post({ quantity: 4, unitCost: 100, expirationDate: FUTURE }),
        201,
      );
      const otherCost = expectStatus(
        await post({ quantity: 5, unitCost: 110, expirationDate: FUTURE }),
        201,
      );
      const otherExpiry = expectStatus(
        await post({ quantity: 6, unitCost: 100, expirationDate: FUTURE_2 }),
        201,
      );

      expect(same).toMatchObject({
        lotCreated: false,
        lot: { id: a.lot.id, currentQuantity: 14, initialQuantity: 14 },
      });
      expect(same.movement.quantityAfter).toBe(14);
      expect(otherCost.lotCreated).toBe(true);
      expect(otherExpiry.lotCreated).toBe(true);
      expect(
        new Set([a.lot.id, otherCost.lot.id, otherExpiry.lot.id]).size,
      ).toBe(3);

      const detail = await stockOf(product.id);
      expect(detail.stock).toMatchObject({ onHand: 25, activeLots: 3 });
      expect(detail.lots).toHaveLength(3);
      // Lotes en orden FEFO: el que vence antes primero.
      expect(
        detail.lots.map((l: { expiresAt: string }) => l.expiresAt),
      ).toEqual([FUTURE, FUTURE, FUTURE_2]);
    });

    it('con código de lote: crea, suma al mismo y rechaza otro costo o vencimiento', async () => {
      const product = await createProduct(admin, {
        tracksLots: true,
        tracksExpiration: true,
      });
      const body = {
        sku: product.sku,
        lotCode: 'L-045',
        unitCost: 100,
        expirationDate: FUTURE,
        manufacturedDate: '2026-11-20',
      };
      const first = expectStatus(
        await receive(admin, {
          ...body,
          quantity: 10,
          extraAttributes: { proveedor: 'ACME' },
        }),
        201,
      );
      expect(first.lot).toMatchObject({
        lotCode: 'L-045',
        manufacturedAt: '2026-11-20',
        expiresAt: FUTURE,
        attributes: { proveedor: 'ACME' },
      });
      const again = expectStatus(
        await receive(admin, { ...body, quantity: 5 }),
        201,
      );
      expect(again).toMatchObject({
        lotCreated: false,
        lot: { id: first.lot.id, currentQuantity: 15 },
      });

      expectStatus(
        await receive(admin, { ...body, quantity: 1, unitCost: 120 }),
        409,
        /otro costo o fecha/,
      );
      expectStatus(
        await receive(admin, {
          ...body,
          quantity: 1,
          expirationDate: FUTURE_2,
        }),
        409,
        /otro costo o fecha/,
      );
      expect((await stockOf(product.id)).stock.onHand).toBe(15);
    });

    it('elige un lote existente por lotId, sin repetir costo ni vencimiento', async () => {
      const product = await createProduct(admin, { tracksExpiration: true });
      const first = expectStatus(
        await receive(admin, {
          sku: product.sku,
          quantity: 10,
          unitCost: 100,
          expirationDate: FUTURE,
        }),
        201,
      );
      const added = expectStatus(
        await receive(admin, {
          sku: product.sku,
          quantity: 5,
          lotId: first.lot.id,
        }),
        201,
      );
      expect(added).toMatchObject({
        lotCreated: false,
        lot: { id: first.lot.id, currentQuantity: 15, unitCost: '100.0000' },
        movement: { quantityDelta: 5, unitCost: '100.0000' },
      });
      expectStatus(
        await receive(admin, {
          sku: product.sku,
          quantity: 1,
          lotId: first.lot.id,
          unitCost: 999,
        }),
        409,
      );

      // Un lote de otro producto no sirve.
      const other = await createProduct(admin);
      expectStatus(
        await receive(admin, {
          productId: other.id,
          quantity: 1,
          lotId: first.lot.id,
        }),
        404,
        /lote/,
      );
      expectStatus(
        await receive(admin, {
          sku: product.sku,
          quantity: 1,
          lotId: first.lot.id,
          lotCode: 'X',
        }),
        400,
      );
    });

    it('si el producto exige vencimiento o lote, los pide', async () => {
      const perishable = await createProduct(admin, {
        tracksExpiration: true,
        tracksLots: true,
      });
      expectStatus(
        await receive(admin, {
          sku: perishable.sku,
          quantity: 1,
          unitCost: 1,
          lotCode: 'A',
        }),
        400,
        /vencimiento/,
      );
      expectStatus(
        await receive(admin, {
          sku: perishable.sku,
          quantity: 1,
          unitCost: 1,
          expirationDate: FUTURE,
        }),
        400,
        /código de lote/,
      );
      expectStatus(
        await receive(admin, {
          sku: perishable.sku,
          quantity: 1,
          unitCost: 1,
          lotCode: 'A',
          expirationDate: '2020-01-01',
        }),
        400,
        /vencida/,
      );
      expect((await stockOf(perishable.id)).lots).toEqual([]);
    });

    it('valida la entrada', async () => {
      const product = await createProduct(admin);
      const base = { sku: product.sku, quantity: 1, unitCost: 1 };
      const bad = async (patch: object, status = 400, message?: RegExp) =>
        expectStatus(
          await receive(admin, { ...base, ...patch }),
          status,
          message,
        );

      await bad({ quantity: 0 }, 400, /mayor que 0/);
      await bad({ quantity: -2 });
      await bad({ quantity: 1.5 }, 400, /entero/);
      await bad({ quantity: '5' });
      await bad({ unitCost: -1 }, 400, /negativo/);
      await bad({ unitCost: 1.23456 }, 400, /4 decimales/);
      await bad({ unitCost: 'barato' });
      await bad({ unitCost: undefined }, 400, /unitCost es obligatorio/);
      await bad({ expirationDate: '01/03/2027' }, 400, /AAAA-MM-DD/);
      await bad({ expirationDate: '2030-02-31' }, 400, /AAAA-MM-DD/);
      await bad(
        { manufacturedDate: FUTURE, expirationDate: '2030-01-01' },
        400,
        /anterior a la fabricación/,
      );
      await bad({ productId: product.id }, 400, /exactamente uno/);
      await bad({ lotId: 'no-uuid' });
      await bad({ campoInventado: 1 }, 400, /should not exist/);
      await bad({ extraAttributes: 'texto' });
      await bad({ sku: undefined, barcode: undefined }, 400, /exactamente uno/);
      await bad({ sku: 'NO-EXISTE' }, 404, /SKU/);
      await bad({ sku: undefined, barcode: '000000' }, 404, /código de barras/);
      expect((await stockOf(product.id)).stock.onHand).toBe(0);
    });

    it('un vendedor no ingresa existencias y un comercio no toca productos de otro', async () => {
      const product = await createProduct(admin);
      expectStatus(
        await receive(seller, { sku: product.sku, quantity: 1, unitCost: 1 }),
        403,
      );
      expectStatus(
        await receive(adminB, { sku: product.sku, quantity: 1, unitCost: 1 }),
        404,
      );
      expectStatus(
        await receive(adminB, {
          productId: product.id,
          quantity: 1,
          unitCost: 1,
        }),
        404,
      );
      expectStatus(
        await receive(root, { sku: product.sku, quantity: 1, unitCost: 1 }),
        400,
        /tenantId/,
      );
      const asRoot = expectStatus(
        await receive(root, {
          sku: product.sku,
          quantity: 2,
          unitCost: 1,
          tenantId: ids['tenant_a'],
        }),
        201,
      );
      expect(asRoot.lot.tenantId).toBe(ids['tenant_a']);
    });
  });

  describe('costo por tanda y margen de ganancia', () => {
    it('calcula el costo unitario con el costo del lote y los adicionales', async () => {
      const product = await createProduct(admin, { salePrice: 25000 });
      const result = expectStatus(
        await receive(admin, {
          productId: product.id,
          quantity: 20,
          lotCost: 360000,
          additionalCosts: 10000,
        }),
        201,
      );
      expect(result.lot.unitCost).toBe('18500.0000');
      expect(result.movement).toMatchObject({
        lotCost: '360000.00',
        additionalCosts: '10000.00',
      });
    });

    it('sin margen de ganancia responde 409 y no guarda nada', async () => {
      const product = await createProduct(admin, { salePrice: 25000 });
      expectStatus(
        await receive(admin, {
          productId: product.id,
          quantity: 20,
          lotCost: 490000,
          additionalCosts: 10000,
        }),
        409,
        /margen de ganancia/,
      );
      const detail = await stockOf(product.id);
      expect(detail.lots).toEqual([]);
    });

    it('valida los montos y que no se mezclen con el costo unitario', async () => {
      const product = await createProduct(admin);
      const check = async (body: object, status: number, message: RegExp) =>
        expectStatus(
          await receive(admin, { productId: product.id, quantity: 2, ...body }),
          status,
          message,
        );
      await check({ lotCost: -1 }, 400, /lotCost no puede ser negativo/);
      await check({ lotCost: 1.234 }, 400, /lotCost/);
      await check(
        { lotCost: 100, additionalCosts: -5 },
        400,
        /additionalCosts no puede ser negativo/,
      );
      await check({ lotCost: 100, unitCost: 50 }, 400, /no ambos/);
      await check(
        { unitCost: 50, additionalCosts: 5 },
        400,
        /junto con lotCost/,
      );
    });
  });

  describe('unidades de medida', () => {
    it('lista las que ya usa el comercio, sin repetir y solo las suyas', async () => {
      const own = `saco-${Date.now() % 100000}`;
      await createProduct(admin, { unit: own });
      await createProduct(admin, { unit: own });
      const other = `bidón-${Date.now() % 100000}`;
      await createProduct(adminB, { unit: other });

      const units: string[] = expectStatus(
        await call('get', '/products/units', seller),
        200,
      );
      expect(units.filter((u) => u === own)).toHaveLength(1);
      expect(units).not.toContain(other);
      expect([...units].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))).toEqual(
        units,
      );
    });
  });

  describe('imagen del producto', () => {
    /** WebP sin pérdida (VP8L) mínimo de `side`×`side`: basta la cabecera. */
    const webp = (side: number, total = 64) => {
      const b = Buffer.alloc(total);
      b.write('RIFF', 0, 'ascii');
      b.writeUInt32LE(total - 8, 4);
      b.write('WEBPVP8L', 8, 'ascii');
      b.writeUInt32LE(total - 20, 16);
      const bits = (side - 1) | ((side - 1) << 14);
      b[20] = 0x2f;
      b.writeUInt32LE(bits >>> 0, 21);
      return b;
    };
    const putImage = (
      token: string,
      productId: string,
      files: { image?: Buffer; thumb?: Buffer },
    ) => {
      const form = new FormData();
      for (const [name, data] of Object.entries(files)) {
        if (data) form.append(name, new Blob([new Uint8Array(data)]), name);
      }
      return axios.put(`/api/products/${productId}/image`, form, {
        headers: { Authorization: `Bearer ${token}` },
        validateStatus: () => true,
      });
    };
    /** La URL se usa tal cual, sin token (como un <img>). */
    const fetchImage = (path: string) =>
      axios.get(`/api${path}`, {
        responseType: 'arraybuffer',
        validateStatus: () => true,
      });

    it('guarda los archivos fuera de la base, los sirve sin token, reemplaza y quita la imagen', async () => {
      const product = await createProduct(admin);
      expect(product.image).toBeNull();
      expect(product.imagePath).toBeNull();

      const first = expectStatus(
        await putImage(admin, product.id, {
          image: webp(512),
          thumb: webp(128),
        }),
        200,
      );
      // En la base solo queda la referencia.
      expect(first.imagePath).toMatch(
        new RegExp(`^products/${product.tenantId}/${product.id}/[\\w-]{22}\\.webp$`),
      );
      expect(first.image).toEqual({
        url: `/media/${first.imagePath}`,
        thumbUrl: `/media/${first.imagePath.replace('.webp', '-thumb.webp')}`,
      });

      const res = await fetchImage(first.image.thumbUrl);
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('image/webp');
      expect(res.headers['cache-control']).toContain('immutable');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(Buffer.from(res.data).equals(webp(128))).toBe(true);

      // El detalle trae las mismas URL.
      expect((await stockOf(product.id)).image).toEqual(first.image);

      // Reemplazar cambia el nombre y borra los archivos anteriores.
      const second = expectStatus(
        await putImage(admin, product.id, {
          image: webp(512, 80),
          thumb: webp(128, 80),
        }),
        200,
      );
      expect(second.imagePath).not.toBe(first.imagePath);
      expect((await fetchImage(first.image.url)).status).toBe(404);
      expect((await fetchImage(first.image.thumbUrl)).status).toBe(404);
      expect((await fetchImage(second.image.url)).status).toBe(200);

      const removed = expectStatus(
        await call('delete', `/products/${product.id}/image`, admin),
        200,
      );
      expect(removed.image).toBeNull();
      expect(removed.imagePath).toBeNull();
      expect((await fetchImage(second.image.url)).status).toBe(404);
    });

    it('la carpeta de archivos no lista contenido ni deja salir de ella', async () => {
      expect((await fetchImage('/media/')).status).toBe(404);
      expect((await fetchImage('/media/products/')).status).toBe(404);
      expect((await fetchImage('/media/../.env')).status).toBe(404);
      expect((await fetchImage('/media/%2e%2e/.env')).status).toBe(404);
    });

    it('valida formato, dimensiones, peso y que vengan ambas variantes', async () => {
      const product = await createProduct(admin);
      const check = async (
        files: { image?: Buffer; thumb?: Buffer },
        status: number,
        message?: RegExp,
      ) =>
        expectStatus(await putImage(admin, product.id, files), status, message);
      await check({ image: webp(512) }, 400, /miniatura es obligatoria/);
      await check({ image: webp(500), thumb: webp(128) }, 400, /512×512/);
      await check({ image: webp(512), thumb: webp(512) }, 400, /128×128/);
      await check(
        { image: Buffer.from('<svg onload=alert(1)>'), thumb: webp(128) },
        400,
        /WebP o JPEG/,
      );
      await check({ image: webp(512, 200 * 1024), thumb: webp(128) }, 413);
      expect((await stockOf(product.id)).image).toBeNull();
    });

    it('un vendedor no la cambia y otro comercio no la toca', async () => {
      const product = await createProduct(admin);
      const files = { image: webp(512), thumb: webp(128) };
      expectStatus(await putImage(seller, product.id, files), 403);
      expectStatus(await putImage(adminB, product.id, files), 404);
      expectStatus(
        await call('delete', `/products/${product.id}/image`, seller),
        403,
      );
    });
  });

  describe('ingreso por lote de ítems (lector de códigos)', () => {
    const batch = (token: string, body: object) =>
      call('post', '/stock/receipts/batch', token, {
        pointOfSaleId: defaultPos(token),
        ...body,
      });

    it('procesa una ráfaga: repetidos se acumulan en el mismo lote y se resumen los totales', async () => {
      const [a, b] = [await createProduct(admin), await createProduct(admin)];
      const scan = (p: { barcode: string }) => ({
        barcode: p.barcode,
        quantity: 1,
        unitCost: 100,
      });
      const res = expectStatus(
        await batch(admin, {
          reference: 'REC-77',
          items: [
            scan(a),
            scan(a),
            scan(a),
            { ...scan(b), quantity: 5, reference: 'FAC-B' },
            { sku: b.sku, quantity: 2, unitCost: 130 },
          ],
        }),
        201,
      );
      expect(res).toMatchObject({
        count: 5,
        totalQuantity: 10,
        lotsCreated: 3,
      });
      expect(
        res.items.map((i: { lotCreated: boolean }) => i.lotCreated),
      ).toEqual([true, false, false, true, true]);
      expect(res.items[2].movement.quantityAfter).toBe(3);
      expect(res.items[0].movement.reference).toBe('REC-77');
      expect(res.items[3].movement.reference).toBe('FAC-B');

      expect((await stockOf(a.id)).stock).toMatchObject({
        onHand: 3,
        activeLots: 1,
      });
      expect((await stockOf(b.id)).stock).toMatchObject({
        onHand: 7,
        activeLots: 2,
      });
    });

    it('es todo o nada: si un ítem falla no se guarda ninguno y se indica cuál', async () => {
      const [a, b] = [
        await createProduct(admin),
        await createProduct(admin, { tracksExpiration: true }),
      ];
      const res = await batch(admin, {
        items: [
          { productId: a.id, quantity: 4, unitCost: 10 },
          { productId: a.id, quantity: 2, unitCost: 20 },
          { productId: b.id, quantity: 1, unitCost: 10 }, // falta vencimiento
        ],
      });
      expectStatus(res, 400, /Ítem 3: .*vencimiento/);
      expect((await stockOf(a.id)).stock.onHand).toBe(0);
      expect((await stockOf(a.id)).lots).toEqual([]);
    });

    it('revierte también cuando el fallo es un conflicto de lote o un producto inexistente', async () => {
      const a = await createProduct(admin, { tracksLots: true });
      const conflict = await batch(admin, {
        items: [
          { sku: a.sku, quantity: 5, unitCost: 10, lotCode: 'Z' },
          { sku: a.sku, quantity: 5, unitCost: 99, lotCode: 'Z' },
        ],
      });
      expectStatus(conflict, 409, /Ítem 2: .*otro costo o fecha/);
      expectStatus(
        await batch(admin, {
          items: [
            { sku: a.sku, quantity: 5, unitCost: 10, lotCode: 'Z' },
            { sku: 'NO-EXISTE', quantity: 1, unitCost: 1 },
          ],
        }),
        404,
        /Ítem 2/,
      );
      expect((await stockOf(a.id)).lots).toEqual([]);
    });

    it('valida la lista antes de tocar la base', async () => {
      const p = await createProduct(admin);
      const ok = { sku: p.sku, quantity: 1, unitCost: 1 };
      expectStatus(await batch(admin, {}), 400, /items/);
      expectStatus(await batch(admin, { items: [] }), 400, /al menos un ítem/);
      expectStatus(await batch(admin, { items: 'x' }), 400);
      expectStatus(
        await batch(admin, { items: Array.from({ length: 201 }, () => ok) }),
        400,
        /Máximo 200/,
      );
      expectStatus(
        await batch(admin, { items: [ok, { ...ok, quantity: 0 }] }),
        400,
        /quantity/,
      );
      expectStatus(
        await batch(admin, { items: [{ ...ok, campoInventado: 1 }] }),
        400,
        /should not exist/,
      );
      expectStatus(
        await batch(admin, { items: [ok], campoInventado: 1 }),
        400,
        /should not exist/,
      );
      expect((await stockOf(p.id)).stock.onHand).toBe(0);
    });

    it('acepta el máximo de ítems', async () => {
      const p = await createProduct(admin);
      const res = expectStatus(
        await batch(admin, {
          items: Array.from({ length: 200 }, () => ({
            sku: p.sku,
            quantity: 1,
            unitCost: 3,
          })),
        }),
        201,
      );
      expect(res).toMatchObject({
        count: 200,
        totalQuantity: 200,
        lotsCreated: 1,
      });
      expect((await stockOf(p.id)).stock.onHand).toBe(200);
    });

    it('permisos: un vendedor no ingresa y un comercio no mezcla productos ajenos', async () => {
      const p = await createProduct(admin);
      const items = [{ sku: p.sku, quantity: 1, unitCost: 1 }];
      expectStatus(await batch(seller, { items }), 403);
      expectStatus(await batch(adminB, { items }), 404, /Ítem 1/);
      expectStatus(await batch(root, { items }), 400, /tenantId/);
      expectStatus(
        await batch(root, { items, tenantId: ids['tenant_a'] }),
        201,
      );
    });

    it('lotes simultáneos que tocan los mismos productos en distinto orden no se bloquean ni duplican lotes', async () => {
      const [a, b] = [await createProduct(admin), await createProduct(admin)];
      const line = (p: { sku: string }, quantity: number) => ({
        sku: p.sku,
        quantity,
        unitCost: 50,
      });
      const results = await Promise.all(
        [0, 1, 2, 3].map((i) =>
          batch(admin, {
            items: i % 2 ? [line(a, 1), line(b, 2)] : [line(b, 2), line(a, 1)],
          }),
        ),
      );
      results.forEach((r) => expectStatus(r, 201));
      expect((await stockOf(a.id)).stock).toMatchObject({
        onHand: 4,
        activeLots: 1,
      });
      expect((await stockOf(b.id)).stock).toMatchObject({
        onHand: 8,
        activeLots: 1,
      });
    });
  });

  describe('inventario por punto de venta', () => {
    let north: string;

    beforeAll(async () => {
      north = expectStatus(
        await call('post', `/tenants/${ids['tenant_a']}/points-of-sale`, root, {
          name: 'Norte',
        }),
        201,
      ).id;
    });

    it('el ingreso exige un punto de venta válido', async () => {
      const product = await createProduct(admin);
      const body = { productId: product.id, quantity: 1, unitCost: 1 };
      // Sin sede: la validación del cuerpo lo rechaza.
      expectStatus(
        await call('post', '/stock/receipts', admin, body),
        400,
        /pointOfSaleId/,
      );
      // De otro comercio: no existe para este.
      expectStatus(
        await call('post', '/stock/receipts', admin, {
          ...body,
          pointOfSaleId: ids['pos_b'],
        }),
        404,
        /punto de venta/i,
      );
    });

    it('no ingresa a una sede inactiva', async () => {
      const closed = expectStatus(
        await call('post', `/tenants/${ids['tenant_a']}/points-of-sale`, root, {
          name: 'Cerrada',
        }),
        201,
      ).id;
      expectStatus(
        await call('patch', `/points-of-sale/${closed}`, root, {
          active: false,
        }),
        200,
      );
      const product = await createProduct(admin);
      expectStatus(
        await receive(admin, {
          productId: product.id,
          quantity: 1,
          unitCost: 1,
          pointOfSaleId: closed,
        }),
        409,
        /inactivo/,
      );
    });

    it('cada sede tiene su stock; el listado y el detalle filtran por sede', async () => {
      const product = await createProduct(admin);
      expectStatus(
        await receive(admin, {
          productId: product.id,
          quantity: 10,
          unitCost: 100,
        }),
        201,
      );
      expectStatus(
        await receive(admin, {
          productId: product.id,
          quantity: 4,
          unitCost: 100,
          pointOfSaleId: north,
        }),
        201,
      );

      const detail = async (query = '') =>
        expectStatus(
          await call('get', `/products/${product.id}${query}`, admin),
          200,
        );
      expect((await detail()).stock.onHand).toBe(14);
      const main = await detail(`?pointOfSaleId=${ids['pos_a']}`);
      expect(main.stock.onHand).toBe(10);
      expect(main.lots).toHaveLength(1);
      expect(main.lots[0].pointOfSaleId).toBe(ids['pos_a']);
      expect((await detail(`?pointOfSaleId=${north}`)).stock.onHand).toBe(4);

      const listed = async (posId?: string) => {
        const res = expectStatus(
          await call(
            'get',
            `/products?search=${product.sku}${posId ? `&pointOfSaleId=${posId}` : ''}`,
            admin,
          ),
          200,
        );
        return res.items[0].onHand;
      };
      expect(await listed()).toBe(14);
      expect(await listed(north)).toBe(4);
    });

    it('el mismo código de lote convive en dos sedes', async () => {
      const product = await createProduct(admin, { tracksLots: true });
      const lot = (pointOfSaleId: string, unitCost: number) => ({
        productId: product.id,
        pointOfSaleId,
        quantity: 2,
        unitCost,
        lotCode: 'L-1',
      });
      expectStatus(await receive(admin, lot(ids['pos_a'], 10)), 201);
      expectStatus(await receive(admin, lot(north, 99)), 201);
      expectStatus(
        await receive(admin, lot(ids['pos_a'], 77)),
        409,
        /LOT|lote/i,
      );
    });

    it('filtrar por una sede de otro comercio responde 404', async () => {
      expectStatus(
        await call('get', `/products?pointOfSaleId=${ids['pos_b']}`, admin),
        404,
      );
    });

    it('el ingreso por lote de ítems va a una sola sede', async () => {
      const product = await createProduct(admin);
      const res = expectStatus(
        await call('post', '/stock/receipts/batch', admin, {
          pointOfSaleId: north,
          items: [{ productId: product.id, quantity: 3, unitCost: 5 }],
        }),
        201,
      );
      expect(res.pointOfSaleId).toBe(north);
      expect(res.items[0].lot.pointOfSaleId).toBe(north);
    });
  });

  describe('ingreso con fecha y códigos por unidad', () => {
    const today = new Date().toISOString().slice(0, 10);

    it('solo por cantidad: no crea unidades y la fecha de ingreso es hoy', async () => {
      const product = await createProduct(admin);
      const res = expectStatus(
        await receive(admin, {
          productId: product.id,
          quantity: 5,
          unitCost: 10,
        }),
        201,
      );
      expect(res.units).toEqual([]);
      expect(res.movement.entryDate).toBe(today);
    });

    it('con códigos por unidad: los guarda y respeta la fecha indicada', async () => {
      const product = await createProduct(admin);
      const codes = [`U-${run}-1`, `U-${run}-2`];
      const res = expectStatus(
        await receive(admin, {
          productId: product.id,
          quantity: 5,
          unitCost: 10,
          entryDate: '2026-01-15',
          unitBarcodes: codes,
        }),
        201,
      );
      expect(res.movement.entryDate).toBe('2026-01-15');
      expect(
        res.units.map((u: { unitBarcode: string }) => u.unitBarcode),
      ).toEqual(codes);
      expect(res.units[0]).toMatchObject({
        lotId: res.lot.id,
        pointOfSaleId: ids['pos_a'],
        status: 'in_stock',
      });
    });

    it('rechaza códigos repetidos, de más, ya usados y fechas futuras', async () => {
      const product = await createProduct(admin);
      const base = { productId: product.id, quantity: 2, unitCost: 10 };
      expectStatus(
        await receive(admin, { ...base, unitBarcodes: ['R1', 'R1'] }),
        400,
        /repetidos/,
      );
      expectStatus(
        await receive(admin, {
          ...base,
          unitBarcodes: [`C-${run}-1`, `C-${run}-2`, `C-${run}-3`],
        }),
        400,
        /cantidad/,
      );
      expectStatus(
        await receive(admin, { ...base, unitBarcodes: [`D-${run}`] }),
        201,
      );
      expectStatus(
        await receive(admin, { ...base, unitBarcodes: [`D-${run}`] }),
        409,
        /ya existe/i,
      );
      expectStatus(
        await receive(admin, { ...base, entryDate: '2999-01-01' }),
        400,
        /futura/,
      );
      // Nada de lo rechazado dejó existencias: solo cuenta el ingreso válido.
      expect((await stockOf(product.id)).stock.onHand).toBe(2);
    });

    it('en el ingreso por lote de ítems un código repetido revierte todo', async () => {
      const [a, b] = [await createProduct(admin), await createProduct(admin)];
      const res = await call('post', '/stock/receipts/batch', admin, {
        pointOfSaleId: ids['pos_a'],
        items: [
          {
            productId: a.id,
            quantity: 1,
            unitCost: 1,
            unitBarcodes: [`B-${run}`],
          },
          {
            productId: b.id,
            quantity: 1,
            unitCost: 1,
            unitBarcodes: [`B-${run}`],
          },
        ],
      });
      expectStatus(res, 409, /Ítem 2/);
      expect((await stockOf(a.id)).stock.onHand).toBe(0);
    });
  });
});
