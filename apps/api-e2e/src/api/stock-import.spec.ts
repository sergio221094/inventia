/**
 * Importación masiva de existencias (.xlsx / .csv) contra una API y una base
 * reales. Requiere migraciones aplicadas y el administrador global del seed
 * (SEED_ADMIN_*).
 */
import { createHash } from 'node:crypto';
import axios, { type AxiosResponse } from 'axios';
import * as ExcelJS from 'exceljs';

const run = Date.now().toString(36);
const password = 'Clave-de-prueba-123';
const HEADER =
  'sku,barcode,lot_code,quantity,unit_cost,expiration_date,manufactured_date,extra_attributes,reference';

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

const sha256 = (buffer: Buffer) =>
  createHash('sha256').update(buffer).digest('hex');

/** Cuerpo del CSV: el encabezado estándar y las filas dadas. */
const csv = (...rows: string[]) =>
  Buffer.from([HEADER, ...rows].join('\n'), 'utf8');

async function xlsx(rows: (string | number | Date | null)[][]) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Existencias');
  rows.forEach((row) => sheet.addRow(row));
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

describe('importación masiva de existencias', () => {
  let root: string;
  let admin: string;
  let seller: string;
  let adminB: string;
  const ids: Record<string, string> = {};

  let n = 0;
  const unique = () => {
    n += 1;
    return {
      sku: `IMP-${run}-${n}`,
      barcode: `88${run}${n}`,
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

  /** Sube un archivo como multipart/form-data. */
  const upload = (
    path: string,
    token: string | undefined,
    file: Buffer | undefined,
    fields: Record<string, string> = {},
    fileName = 'datos.csv',
  ) => {
    const form = new FormData();
    if (file) form.append('file', new Blob([new Uint8Array(file)]), fileName);
    // Sede por defecto de cada token; un test puede indicar otra (o '' = no enviarla).
    const withPos = {
      pointOfSaleId: token === adminB ? ids['pos_b'] : ids['pos_a'],
      ...fields,
    };
    for (const [key, value] of Object.entries(withPos)) {
      if (value !== '') form.append(key, value);
    }
    return axios.post(`/api${path}`, form, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      validateStatus: () => true,
      maxBodyLength: Infinity,
    });
  };
  const preview = (
    file?: Buffer,
    fields?: Record<string, string>,
    token = admin,
    name?: string,
  ) => upload('/stock/imports/preview', token, file, fields, name);
  const importFile = (
    file?: Buffer,
    fields?: Record<string, string>,
    token = admin,
    name?: string,
  ) => upload('/stock/imports', token, file, fields, name);

  const detail = async (productId: string, token = admin) =>
    expectStatus(await call('get', `/products/${productId}`, token), 200);
  const history = async (token = admin, query = '') =>
    expectStatus(await call('get', `/stock/imports${query}`, token), 200);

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
          name: `Importación ${key} ${run}`,
        }),
        201,
      ).id;
      expectStatus(
        await call('post', '/users', root, {
          role: 'tenant_admin',
          username: `imp.admin.${key}.${run}`,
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
    admin = expectStatus(await login(`imp.admin.a.${run}`), 200).accessToken;
    adminB = expectStatus(await login(`imp.admin.b.${run}`), 200).accessToken;
    expectStatus(
      await call('post', '/users', admin, {
        role: 'seller',
        username: `imp.seller.${run}`,
        fullName: 'Vendedor',
        phone: '3001234567',
        password,
      }),
      201,
    );
    seller = expectStatus(await login(`imp.seller.${run}`), 200).accessToken;
  });

  describe('permisos', () => {
    it('exige token y no es para vendedores', async () => {
      const file = csv('A,,,1,1,,,,');
      expect((await preview(file, undefined, '')).status).toBe(401);
      expect((await importFile(file, undefined, '')).status).toBe(401);
      expect((await preview(file, undefined, seller)).status).toBe(403);
      expect((await importFile(file, undefined, seller)).status).toBe(403);
      expectStatus(await call('get', '/stock/imports/template', seller), 403);
      expectStatus(await call('get', '/stock/imports', seller), 403);
    });

    it('el administrador global debe indicar el comercio y un comercio no sale del suyo', async () => {
      const p = await createProduct(admin);
      const file = csv(`${p.sku},,,1,1,,,,`);
      expectStatus(await preview(file, undefined, root), 400, /tenantId/);
      const asRoot = expectStatus(
        await preview(file, { tenantId: ids['tenant_a'] }, root),
        200,
      );
      expect(asRoot.summary.validRows).toBe(1);
      expectStatus(await preview(file, { tenantId: ids['tenant_b'] }), 403);
      expectStatus(await call('get', '/stock/imports', root), 400, /tenantId/);
      expectStatus(
        await call('get', `/stock/imports?tenantId=${ids['tenant_a']}`, root),
        200,
      );
    });
  });

  describe('plantilla', () => {
    it('CSV: UTF-8 con BOM y los encabezados esperados', async () => {
      const res = await axios.get('/api/stock/imports/template?format=csv', {
        headers: { Authorization: `Bearer ${admin}` },
        responseType: 'arraybuffer',
        validateStatus: () => true,
      });
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/text\/csv/);
      expect(res.headers['content-disposition']).toMatch(
        /plantilla-importacion-existencias\.csv/,
      );
      const text = Buffer.from(res.data).toString('utf8');
      expect(text.startsWith('\uFEFF')).toBe(true);
      expect(text.replace(/^\uFEFF/, '').trim()).toBe(HEADER);
    });

    it('XLSX (por defecto): hojas «Existencias» e «Instrucciones»; con examples trae filas', async () => {
      const get = (query: string) =>
        axios.get(`/api/stock/imports/template${query}`, {
          headers: { Authorization: `Bearer ${admin}` },
          responseType: 'arraybuffer',
          validateStatus: () => true,
        });
      const res = await get('');
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/spreadsheetml/);
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(Buffer.from(res.data));
      expect(book.worksheets.map((s) => s.name)).toEqual([
        'Existencias',
        'Instrucciones',
      ]);
      expect(book.getWorksheet('Existencias')?.getRow(1).values).toEqual(
        expect.arrayContaining([
          'sku',
          'barcode',
          'lot_code',
          'quantity',
          'unit_cost',
        ]),
      );
      expect(book.getWorksheet('Existencias')?.rowCount).toBe(1);

      const withExamples = new ExcelJS.Workbook();
      await withExamples.xlsx.load(
        Buffer.from((await get('?examples=true')).data),
      );
      expect(
        withExamples.getWorksheet('Existencias')?.rowCount,
      ).toBeGreaterThan(1);
    });

    it('formato inválido → 400', async () => {
      expectStatus(
        await call('get', '/stock/imports/template?format=pdf', admin),
        400,
      );
    });
  });

  describe('vista previa (dry-run)', () => {
    it('informa filas válidas con el lote que se usaría y no guarda nada', async () => {
      const [a, b] = [
        await createProduct(admin),
        await createProduct(admin, {
          tracksLots: true,
          tracksExpiration: true,
        }),
      ];
      const file = csv(
        `${a.sku},,,24,2500.50,,,,FAC-1`,
        `,${a.barcode},,6,2500.50,,,,`,
        `${b.sku},,L-1,40,1800,2030-06-30,20/11/2026,"{""proveedor"":""ACME""}",`,
      );
      const before = (await history()).items.length;
      const res = expectStatus(await preview(file), 200);

      expect(res).toMatchObject({
        dryRun: true,
        committed: false,
        importId: null,
        fileName: 'datos.csv',
        format: 'csv',
        mode: 'strict',
        alreadyImported: null,
        ignoredColumns: [],
        summary: {
          totalRows: 3,
          validRows: 3,
          invalidRows: 0,
          totalQuantity: 70,
          lotsCreated: 2,
          lotsUpdated: 0,
          productsAffected: 2,
        },
      });
      expect(res.fileHash).toBe(sha256(file));
      expect(
        res.rows.map((r: { row: number; status: string; action: string }) => [
          r.row,
          r.status,
          r.action,
        ]),
      ).toEqual([
        [2, 'valid', 'lot_created'],
        [3, 'valid', 'lot_updated'],
        [4, 'valid', 'lot_created'],
      ]);
      expect(res.rows[0]).toMatchObject({
        product: { id: a.id, sku: a.sku },
        lotCode: expect.stringMatching(/^LOT-\d{8}-001$/),
      });
      expect(res.rows[2].lotCode).toBe('L-1');

      // Nada se guardó.
      expect((await detail(a.id)).stock.onHand).toBe(0);
      expect((await detail(b.id)).lots).toEqual([]);
      expect((await history()).items.length).toBe(before);
    });

    it('reporta cada fila con error: número de fila, columna, código y motivo', async () => {
      const ok = await createProduct(admin);
      const perishable = await createProduct(admin, {
        tracksLots: true,
        tracksExpiration: true,
      });
      const other = await createProduct(admin);
      const file = csv(
        `${ok.sku},,,10,100,,,,`, // 2 ok
        'NO-EXISTE-1,,,5,100,,,,', // 3 producto inexistente
        `${ok.sku},,,0,100,,,,`, // 4 cantidad
        `${ok.sku},,,5,-1,,,,`, // 5 costo
        `${ok.sku},,,5,1,31/02/2030,,,`, // 6 fecha
        `${perishable.sku},,,5,1,,,,`, // 7 exige lote
        `${perishable.sku},,L-9,5,1,,,,`, // 8 exige vencimiento
        `${perishable.sku},,L-9,5,1,2030-01-01,,,`, // 9 ok
        `${perishable.sku},,L-9,5,2,2030-01-01,,,`, // 10 mismo lote, otro costo
        `${ok.sku},${other.barcode},,1,1,,,,`, // 11 sku y barcode de productos distintos
        ',,,1,1,,,,x', // 12 sin producto
      );
      const res = expectStatus(await preview(file), 200);
      expect(res.summary).toMatchObject({
        totalRows: 11,
        validRows: 2,
        invalidRows: 9,
      });
      const errors = res.rows
        .filter((r: { status: string }) => r.status === 'error')
        .map(
          (r: { row: number; errors: { field: string; code: string }[] }) => [
            r.row,
            r.errors[0].field,
            r.errors[0].code,
          ],
        );
      expect(errors).toEqual([
        [3, 'sku', 'PRODUCT_NOT_FOUND'],
        [4, 'quantity', 'INVALID_QUANTITY'],
        [5, 'unit_cost', 'INVALID_UNIT_COST'],
        [6, 'expiration_date', 'INVALID_DATE'],
        [7, 'lot_code', 'LOT_CODE_REQUIRED'],
        [8, 'expiration_date', 'EXPIRATION_REQUIRED'],
        [10, 'lot_code', 'LOT_CONFLICT'],
        [11, 'barcode', 'PRODUCT_MISMATCH'],
        [12, 'sku', 'PRODUCT_REQUIRED'],
      ]);
      expect(
        res.rows.find((r: { row: number }) => r.row === 3).errors[0].message,
      ).toContain('NO-EXISTE-1');
    });

    it('avisa si el archivo ya se importó antes y detecta columnas ignoradas', async () => {
      const p = await createProduct(admin);
      const file = Buffer.from(
        `sku,quantity,unit_cost,Observaciones\n${p.sku},3,10,nada\n`,
      );
      const first = expectStatus(await preview(file), 200);
      expect(first.ignoredColumns).toEqual(['Observaciones']);
      expect(first.alreadyImported).toBeNull();
      const done = expectStatus(await importFile(file), 201);
      expect(
        expectStatus(await preview(file), 200).alreadyImported,
      ).toMatchObject({ importId: done.importId });
    });

    it('lee .xlsx con fechas de celda y códigos numéricos', async () => {
      const numeric = `${Date.now()}${n}`;
      const p = await createProduct(admin, {
        tracksExpiration: true,
        barcode: numeric,
      });
      const file = await xlsx([
        ['sku', 'quantity', 'unit_cost', 'expiration_date'],
        [p.sku, 12, 2500.5, new Date(Date.UTC(2030, 5, 30))],
      ]);
      const res = expectStatus(
        await preview(file, undefined, admin, 'inventario.xlsx'),
        200,
      );
      expect(res).toMatchObject({
        format: 'xlsx',
        fileName: 'inventario.xlsx',
        summary: { validRows: 1 },
      });
      const barcodeFile = await xlsx([
        ['barcode', 'quantity', 'unit_cost'],
        [Number(p.barcode), 1, 1],
      ]);
      expect(
        expectStatus(
          await preview(barcodeFile, undefined, admin, 'c.xlsx'),
          200,
        ).rows[0].product.id,
      ).toBe(p.id);
    });

    it('lee CSV de Excel en español (punto y coma, coma decimal, BOM)', async () => {
      const p = await createProduct(admin);
      const text = `\uFEFFsku;cantidad;costo\r\n${p.sku};5;"2500,50"\r\n`;
      const res = expectStatus(await preview(Buffer.from(text, 'utf8')), 200);
      expect(res.summary).toMatchObject({ validRows: 1, totalQuantity: 5 });
    });
  });

  describe('errores del archivo', () => {
    it('sin archivo, vacío y formato no admitido', async () => {
      expectStatus(await preview(undefined), 400, /campo "file"/);
      expectStatus(await preview(Buffer.alloc(0)), 400, /vacío/);
      const res = await preview(
        Buffer.from('%PDF-1.4'),
        undefined,
        admin,
        'a.pdf',
      );
      expectStatus(res, 400, /\.xlsx o \.csv/);
      expect(res.data.code).toBe('UNSUPPORTED_FORMAT');
    });

    it('faltan columnas obligatorias: dice cuáles', async () => {
      const res = await preview(Buffer.from('sku,quantity\nA,1\n'));
      expectStatus(res, 400, /unit_cost/);
      expect(res.data.code).toBe('MISSING_COLUMNS');
      expectStatus(
        await preview(Buffer.from('quantity,unit_cost\n1,1\n')),
        400,
        /sku o barcode/,
      );
    });

    it('columnas repetidas, sin filas de datos, xlsx dañado y .xls antiguo', async () => {
      expect(
        (
          await preview(
            Buffer.from('sku,quantity,cantidad,unit_cost\nA,1,2,3\n'),
          )
        ).data.code,
      ).toBe('DUPLICATE_COLUMNS');
      expect((await preview(csv())).data.code).toBe('NO_ROWS');
      const broken = Buffer.concat([
        Buffer.from([0x50, 0x4b, 0x03, 0x04]),
        Buffer.from('no es un zip'),
      ]);
      expect(
        (await preview(broken, undefined, admin, 'a.xlsx')).data.code,
      ).toBe('CORRUPT_FILE');
      const xls = Buffer.concat([
        Buffer.from([0xd0, 0xcf, 0x11, 0xe0]),
        Buffer.alloc(64),
      ]);
      expectStatus(
        await preview(xls, undefined, admin, 'a.xls'),
        400,
        /\.xlsx/,
      );
    });

    it('demasiadas filas (400) y archivo demasiado grande (413)', async () => {
      const rows = Array.from({ length: 2001 }, () => 'A,,,1,1,,,,');
      const res = await preview(csv(...rows));
      expectStatus(res, 400, /máximo es 2000/);
      expect(res.data.code).toBe('TOO_MANY_ROWS');
      expect(
        (await preview(Buffer.alloc(5 * 1024 * 1024 + 10, 'a'))).status,
      ).toBe(413);
    });

    it('valida los campos del formulario', async () => {
      const file = csv('A,,,1,1,,,,');
      expectStatus(await preview(file, { mode: 'a_medias' }), 400, /mode/);
      expectStatus(
        await preview(file, { allowDuplicate: 'quizas' }),
        400,
        /allowDuplicate/,
      );
      expectStatus(
        await preview(file, { expectedFileHash: 'abc' }),
        400,
        /SHA-256/,
      );
      expectStatus(
        await preview(file, { tenantId: 'no-uuid' }),
        400,
        /tenantId/,
      );
      expectStatus(
        await preview(file, { campoInventado: '1' }),
        400,
        /should not exist/,
      );
    });
  });

  describe('importación', () => {
    it('modo estricto: aplica el archivo completo, crea lotes y registra el historial', async () => {
      const [a, b] = [
        await createProduct(admin),
        await createProduct(admin, {
          tracksLots: true,
          tracksExpiration: true,
        }),
      ];
      const file = csv(
        `${a.sku},,,24,2500.50,,,,FAC-1`,
        `,${a.barcode},,12,2500.50,,,,FAC-1`,
        `${a.sku},,,6,2700,,,,FAC-2`,
        `${b.sku},,L-045,40,1800,2030-06-30,2026-11-20,"{""proveedor"":""ACME""}",FAC-3`,
      );
      const res = expectStatus(
        await importFile(file, { reference: 'OC-77' }),
        201,
      );
      expect(res).toMatchObject({
        dryRun: false,
        committed: true,
        importId: expect.any(String),
        summary: {
          validRows: 4,
          invalidRows: 0,
          totalQuantity: 82,
          lotsCreated: 3,
          lotsUpdated: 0,
          productsAffected: 2,
        },
      });

      const detailA = await detail(a.id);
      expect(detailA.stock).toMatchObject({ onHand: 42, activeLots: 2 });
      expect(
        detailA.lots
          .map((l: { unitCost: string; currentQuantity: number }) => [
            l.unitCost,
            l.currentQuantity,
          ])
          .sort(),
      ).toEqual([
        ['2500.5000', 36],
        ['2700.0000', 6],
      ]);
      expect((await detail(b.id)).lots[0]).toMatchObject({
        lotCode: 'L-045',
        currentQuantity: 40,
        expiresAt: '2030-06-30',
        manufacturedAt: '2026-11-20',
        attributes: { proveedor: 'ACME' },
      });

      const [entry] = (await history()).items;
      expect(entry).toMatchObject({
        id: res.importId,
        fileName: 'datos.csv',
        fileHash: sha256(file),
        format: 'csv',
        mode: 'strict',
        reference: 'OC-77',
        totalRows: 4,
        importedRows: 4,
        skippedRows: 0,
        totalQuantity: 82,
        lotsCreated: 3,
      });
    });

    it('la importación coincide con lo que anunció la vista previa', async () => {
      const p = await createProduct(admin);
      const file = csv(
        `${p.sku},,,10,100,2030-01-01,,,`,
        `${p.sku},,,5,100,2030-01-01,,,`,
        `${p.sku},,,5,150,2030-01-01,,,`,
      );
      const planned = expectStatus(await preview(file), 200);
      const real = expectStatus(await importFile(file), 201);
      expect(real.rows).toEqual(planned.rows);
      expect(real.summary).toEqual(planned.summary);
    });

    it('modo estricto con errores → 422, con el reporte, y no se guarda nada', async () => {
      const p = await createProduct(admin);
      const file = csv(
        `${p.sku},,,10,100,,,,`,
        'NO-EXISTE-2,,,1,1,,,,',
        `${p.sku},,,5,100,,,,`,
      );
      const before = (await history()).items.length;
      const res = await importFile(file);
      expectStatus(res, 422, /1 fila\(s\) con errores: no se importó nada/);
      expect(res.data.report).toMatchObject({
        committed: false,
        importId: null,
        summary: { validRows: 2, invalidRows: 1 },
      });
      expect(res.data.report.rows[1]).toMatchObject({
        row: 3,
        status: 'error',
        errors: [{ code: 'PRODUCT_NOT_FOUND' }],
      });
      expect((await detail(p.id)).stock.onHand).toBe(0);
      expect((await detail(p.id)).lots).toEqual([]);
      expect((await history()).items.length).toBe(before);
      // Corregido el archivo, ya se puede importar (no quedó registrado como importado).
      const fixed = csv(`${p.sku},,,10,100,,,,`, `${p.sku},,,5,100,,,,`);
      expectStatus(await importFile(fixed), 201);
    });

    it('mode=skip_invalid importa las filas válidas y omite las demás', async () => {
      const p = await createProduct(admin);
      const file = csv(
        `${p.sku},,,10,100,,,,`,
        `${p.sku},,,0,100,,,,`,
        `${p.sku},,,7,100,,,,`,
        'NO-EXISTE-3,,,1,1,,,,',
      );
      const res = expectStatus(
        await importFile(file, { mode: 'skip_invalid' }),
        201,
      );
      expect(res).toMatchObject({
        committed: true,
        mode: 'skip_invalid',
        summary: {
          totalRows: 4,
          validRows: 2,
          invalidRows: 2,
          totalQuantity: 17,
        },
      });
      expect(res.rows.map((r: { status: string }) => r.status)).toEqual([
        'valid',
        'error',
        'valid',
        'error',
      ]);
      expect((await detail(p.id)).stock.onHand).toBe(17);
      expect((await history()).items[0]).toMatchObject({
        importedRows: 2,
        skippedRows: 2,
        mode: 'skip_invalid',
      });
    });

    it('sin ninguna fila válida → 422 aunque sea skip_invalid, y no deja registro', async () => {
      const before = (await history()).items.length;
      const res = await importFile(
        csv('NO-EXISTE-4,,,1,1,,,,', 'NO-EXISTE-5,,,1,1,,,,'),
        { mode: 'skip_invalid' },
      );
      expectStatus(res, 422, /no tiene filas válidas/);
      expect(res.data.report.summary).toMatchObject({
        validRows: 0,
        invalidRows: 2,
      });
      expect((await history()).items.length).toBe(before);
    });

    it('un conflicto de lote a mitad del archivo revierte todo en modo estricto', async () => {
      const p = await createProduct(admin, { tracksLots: true });
      const res = await importFile(
        csv(
          `${p.sku},,A,10,100,,,,`,
          `${p.sku},,B,10,100,,,,`,
          `${p.sku},,A,10,999,,,,`,
        ),
      );
      expectStatus(res, 422);
      expect(res.data.report.rows[2].errors[0].code).toBe('LOT_CONFLICT');
      expect((await detail(p.id)).lots).toEqual([]);
    });

    it('suma a lotes existentes (ingreso manual previo) cuando coinciden', async () => {
      const p = await createProduct(admin, { tracksLots: true });
      expectStatus(
        await call('post', '/stock/receipts', admin, {
          pointOfSaleId: ids['pos_a'],
          sku: p.sku,
          quantity: 10,
          unitCost: 100,
          lotCode: 'M-1',
        }),
        201,
      );
      const res = expectStatus(
        await importFile(csv(`${p.sku},,M-1,5,100,,,,`)),
        201,
      );
      expect(res.summary).toMatchObject({ lotsCreated: 0, lotsUpdated: 1 });
      expect((await detail(p.id)).lots[0]).toMatchObject({
        lotCode: 'M-1',
        currentQuantity: 15,
      });
    });

    it('importa un .xlsx', async () => {
      const p = await createProduct(admin);
      const file = await xlsx([
        ['sku', 'quantity', 'unit_cost', 'reference'],
        [p.sku, 9, 1200, 'FAC-X'],
      ]);
      const res = expectStatus(
        await importFile(file, undefined, admin, 'inventario.xlsx'),
        201,
      );
      expect(res.format).toBe('xlsx');
      expect((await detail(p.id)).stock.onHand).toBe(9);
    });
  });

  describe('archivos repetidos y validación previa', () => {
    it('un archivo idéntico ya importado → 409 con el id; allowDuplicate lo permite', async () => {
      const p = await createProduct(admin);
      const file = csv(`${p.sku},,,5,100,,,,`);
      const first = expectStatus(await importFile(file), 201);
      const again = await importFile(file);
      expectStatus(again, 409, /ya se importó/);
      expect(again.data.importId).toBe(first.importId);
      expect((await detail(p.id)).stock.onHand).toBe(5);

      expectStatus(await importFile(file, { allowDuplicate: 'true' }), 201);
      expect((await detail(p.id)).stock.onHand).toBe(10);
      // Otro comercio puede importar el mismo archivo (el control es por comercio).
      expect(
        expectStatus(await preview(file, undefined, adminB), 200)
          .alreadyImported,
      ).toBeNull();
    });

    it('envíos simultáneos del mismo archivo: solo uno se aplica', async () => {
      const p = await createProduct(admin);
      const file = csv(`${p.sku},,,5,100,,,,`);
      const results = await Promise.all([
        importFile(file),
        importFile(file),
        importFile(file),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
      expect((await detail(p.id)).stock.onHand).toBe(5);
    });

    it('expectedFileHash protege contra un archivo distinto al validado', async () => {
      const p = await createProduct(admin);
      const validated = csv(`${p.sku},,,5,100,,,,`);
      const { fileHash } = expectStatus(await preview(validated), 200);
      const changed = csv(`${p.sku},,,500,100,,,,`);
      expectStatus(
        await importFile(changed, { expectedFileHash: fileHash }),
        409,
        /distinto al que se validó/,
      );
      expect((await detail(p.id)).stock.onHand).toBe(0);
      expectStatus(
        await importFile(validated, { expectedFileHash: fileHash }),
        201,
      );
      expect((await detail(p.id)).stock.onHand).toBe(5);
    });
  });

  describe('aislamiento entre comercios', () => {
    it('los productos de otro comercio no existen y el historial es propio', async () => {
      const p = await createProduct(admin);
      const res = expectStatus(
        await preview(csv(`${p.sku},,,1,1,,,,`), undefined, adminB),
        200,
      );
      expect(res.rows[0].errors[0].code).toBe('PRODUCT_NOT_FOUND');
      expectStatus(
        await importFile(csv(`${p.sku},,,1,1,,,,`), undefined, adminB),
        422,
      );

      expectStatus(await importFile(csv(`${p.sku},,,1,1,,,,`)), 201);
      const mine = (await history()).items.map((i: { id: string }) => i.id);
      const theirs = (await history(adminB)).items.map(
        (i: { id: string }) => i.id,
      );
      expect(mine.length).toBeGreaterThan(0);
      expect(mine.filter((id: string) => theirs.includes(id))).toEqual([]);
    });
  });

  describe('historial', () => {
    it('pagina y ordena del más reciente al más antiguo', async () => {
      const p = await createProduct(admin);
      const first = expectStatus(
        await importFile(csv(`${p.sku},,,1,10,,,,`)),
        201,
      );
      const second = expectStatus(
        await importFile(csv(`${p.sku},,,2,10,,,,`)),
        201,
      );
      const page = await history(admin, '?limit=2&offset=0');
      expect(page).toMatchObject({ limit: 2, offset: 0 });
      expect(page.items.map((i: { id: string }) => i.id)).toEqual([
        second.importId,
        first.importId,
      ]);
      for (const query of ['limit=0', 'limit=101', 'offset=-1']) {
        expectStatus(await call('get', `/stock/imports?${query}`, admin), 400);
      }
    });
  });

  describe('punto de venta', () => {
    it('es obligatorio y debe ser del comercio', async () => {
      const file = csv('A,,,1,1,,,,');
      expectStatus(
        await preview(file, { pointOfSaleId: '' }),
        400,
        /pointOfSaleId/,
      );
      expectStatus(
        await preview(file, { pointOfSaleId: ids['pos_b'] }),
        404,
        /punto de venta/i,
      );
    });

    it('la mercancía entra a la sede elegida y no a las demás', async () => {
      const north = expectStatus(
        await call('post', `/tenants/${ids['tenant_a']}/points-of-sale`, root, {
          name: 'Norte',
        }),
        201,
      ).id;
      const p = await createProduct(admin);
      const res = expectStatus(
        await importFile(csv(`${p.sku},,,6,10,,,,`), { pointOfSaleId: north }),
        201,
      );
      expect(res.pointOfSaleId).toBe(north);
      const inNorth = expectStatus(
        await call('get', `/products/${p.id}?pointOfSaleId=${north}`, admin),
        200,
      );
      expect(inNorth.stock.onHand).toBe(6);
      const inMain = expectStatus(
        await call(
          'get',
          `/products/${p.id}?pointOfSaleId=${ids['pos_a']}`,
          admin,
        ),
        200,
      );
      expect(inMain.stock.onHand).toBe(0);
    });
  });
});
