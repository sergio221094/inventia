import * as ExcelJS from 'exceljs';
import {
  ImportFileError,
  MAX_IMPORT_ROWS,
  buildTemplateCsv,
  buildTemplateXlsx,
  EXAMPLE_ROWS,
  parseImportFile,
} from '../../src';

const csv = (...lines: string[]) => Buffer.from(lines.join('\n'), 'utf8');
const HEADER =
  'sku,barcode,lot_code,quantity,unit_cost,expiration_date,manufactured_date,extra_attributes,reference';

async function xlsx(
  rows: (string | number | Date | null)[][],
  sheetName = 'Existencias',
) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sheetName);
  rows.forEach((row) => sheet.addRow(row));
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

const fileError = (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error('Se esperaba un ImportFileError');
    },
    (error: unknown) => {
      expect(error).toBeInstanceOf(ImportFileError);
      return (error as ImportFileError).code;
    },
  );

describe('parseImportFile · CSV', () => {
  it('lee una fila completa y normaliza los campos', async () => {
    const { format, rows, ignoredColumns } = await parseImportFile(
      csv(
        HEADER,
        ' LECHE-1L ,7701,L-1,24,2500.50,2030-06-30,2026-11-20,"{""proveedor"":""ACME""}",FAC-1',
      ),
      'datos.csv',
    );
    expect(format).toBe('csv');
    expect(ignoredColumns).toEqual([]);
    expect(rows).toEqual([
      {
        row: 2,
        sku: 'LECHE-1L',
        barcode: '7701',
        lotCode: 'L-1',
        quantity: 24,
        unitCost: 2500.5,
        expirationDate: '2030-06-30',
        manufacturedDate: '2026-11-20',
        extraAttributes: { proveedor: 'ACME' },
        reference: 'FAC-1',
        errors: [],
      },
    ]);
  });

  it('numera las filas como en el archivo, salta las vacías y ordena las columnas como vengan', async () => {
    const { rows } = await parseImportFile(
      csv('unit_cost,quantity,sku', '10,1,A', ',,', '', '20,2,B', '30,3,C'),
      'a.csv',
    );
    expect(rows.map((r) => [r.row, r.sku, r.quantity, r.unitCost])).toEqual([
      [2, 'A', 1, 10],
      [5, 'B', 2, 20],
      [6, 'C', 3, 30],
    ]);
  });

  it('acepta punto y coma (Excel en español), BOM, comillas con saltos de línea y CRLF', async () => {
    const text =
      '\uFEFFsku;quantity;unit_cost;extra_attributes\r\nA;5;"2500,50";"línea 1\nlínea 2"\r\n';
    const { rows } = await parseImportFile(Buffer.from(text, 'utf8'), 'es.csv');
    expect(rows[0]).toMatchObject({ sku: 'A', quantity: 5, unitCost: 2500.5 });
    // Texto libre que no es JSON ni clave=valor → error de atributos, no un fallo del archivo.
    expect(rows[0].errors.map((e) => e.code)).toEqual(['INVALID_ATTRIBUTES']);
  });

  it('decodifica Windows-1252 cuando no es UTF-8 válido', async () => {
    const latin1 = Buffer.concat([
      Buffer.from('sku,quantity,unit_cost,reference\nA,1,1,', 'latin1'),
      Buffer.from([0xf3]), // "ó" en Windows-1252
    ]);
    const { rows } = await parseImportFile(latin1, 'ansi.csv');
    expect(rows[0].reference).toBe('ó');
  });

  it('reconoce encabezados en español, con tildes y mayúsculas, e ignora los desconocidos', async () => {
    const { rows, ignoredColumns } = await parseImportFile(
      csv(
        'SKU,Código de Barras,Lote,Cantidad,Costo Unitario,Fecha de Vencimiento,Observaciones',
        'A,,L1,2,10,2030-01-01,nada',
      ),
      'es.csv',
    );
    expect(ignoredColumns).toEqual(['Observaciones']);
    expect(rows[0]).toMatchObject({
      sku: 'A',
      lotCode: 'L1',
      quantity: 2,
      unitCost: 10,
      expirationDate: '2030-01-01',
      errors: [],
    });
  });

  describe('validación por fila', () => {
    const one = async (line: string) =>
      (await parseImportFile(csv(HEADER, line), 'a.csv')).rows[0];
    const codes = async (line: string) =>
      (await one(line)).errors.map((e) => [e.field, e.code]);

    it('exige producto, cantidad y costo', async () => {
      // Una fila totalmente vacía se descarta; esta trae solo una referencia.
      expect(await codes(',,,,,,,,nota')).toEqual([
        ['sku', 'PRODUCT_REQUIRED'],
        ['quantity', 'QUANTITY_REQUIRED'],
        ['unit_cost', 'UNIT_COST_REQUIRED'],
      ]);
    });

    it.each([
      ['0'],
      ['-3'],
      ['1.5'],
      ['abc'],
      ['1e3'],
      ['1000001'],
      ['"1,000"'],
    ])('rechaza quantity %p', async (value) => {
      expect(await codes(`A,,,${value},10,,,,`)).toEqual([
        ['quantity', 'INVALID_QUANTITY'],
      ]);
    });

    it.each([['5'], ['5.0'], ['  7  ']])(
      'acepta quantity %p',
      async (value) => {
        expect((await one(`A,,,${value},10,,,,`)).errors).toEqual([]);
      },
    );

    it.each([['-1'], ['abc'], ['1.23456'], ['$100'], ['10000000000']])(
      'rechaza unit_cost %p',
      async (value) => {
        expect(await codes(`A,,,1,${value},,,,`)).toEqual([
          ['unit_cost', 'INVALID_UNIT_COST'],
        ]);
      },
    );

    it('acepta costo 0 y decimales con punto o coma', async () => {
      expect((await one('A,,,1,0,,,,')).unitCost).toBe(0);
      expect((await one('A,,,1,"12,5",,,,')).unitCost).toBe(12.5);
      expect((await one('A,,,1,12.3456,,,,')).unitCost).toBe(12.3456);
    });

    it.each([
      ['2030-06-30', '2030-06-30'],
      ['30/06/2030', '2030-06-30'],
      ['5/1/2031', '2031-01-05'],
      ['30-06-2030', '2030-06-30'],
    ])('lee la fecha %p', async (input, expected) => {
      expect((await one(`A,,,1,1,${input},,,`)).expirationDate).toBe(expected);
    });

    it.each([
      ['2030-02-30'],
      ['31/04/2030'],
      ['06/30/2030'],
      ['2030/06/30'],
      ['mañana'],
      ['45000'],
      ['1850-01-01'],
    ])('rechaza la fecha %p', async (value) => {
      expect(await codes(`A,,,1,1,${value},,,`)).toEqual([
        ['expiration_date', 'INVALID_DATE'],
      ]);
    });

    it('el vencimiento no puede ser anterior a la fabricación', async () => {
      expect(await codes('A,,,1,1,2030-01-01,2030-02-01,,')).toEqual([
        ['expiration_date', 'INVALID_DATE'],
      ]);
    });

    it('lee atributos como JSON o como clave=valor|clave=valor', async () => {
      expect((await one('A,,,1,1,,,"{""a"":1}",')).extraAttributes).toEqual({
        a: 1,
      });
      expect(
        (await one('A,,,1,1,,,marca=Diana|origen=Tolima,')).extraAttributes,
      ).toEqual({ marca: 'Diana', origen: 'Tolima' });
      expect((await one('A,,,1,1,,,k=a=b,')).extraAttributes).toEqual({
        k: 'a=b',
      });
    });

    it.each([
      ['{no json}'],
      ['[1,2]'],
      ['solo texto'],
      ['=sinclave'],
      ['"{""big"":""' + 'x'.repeat(4100) + '""}"'],
    ])('rechaza extra_attributes %p', async (value) => {
      expect(await codes(`A,,,1,1,,,${value},`)).toEqual([
        ['extra_attributes', 'INVALID_ATTRIBUTES'],
      ]);
    });

    it('limita la longitud de los textos', async () => {
      expect(await codes(`${'x'.repeat(65)},,,1,1,,,,`)).toEqual([
        ['sku', 'VALUE_TOO_LONG'],
      ]);
      expect(await codes(`A,,,1,1,,,,${'x'.repeat(121)}`)).toEqual([
        ['reference', 'VALUE_TOO_LONG'],
      ]);
    });

    it('acumula varios errores de una misma fila', async () => {
      expect(
        (await one('A,,,0,-1,32/01/2030,,,')).errors.map((e) => e.field),
      ).toEqual(['quantity', 'unit_cost', 'expiration_date']);
    });
  });

  describe('errores del archivo', () => {
    it('vacío, solo encabezado, sin encabezado', async () => {
      expect(await fileError(parseImportFile(Buffer.alloc(0), 'a.csv'))).toBe(
        'EMPTY_FILE',
      );
      expect(await fileError(parseImportFile(csv(HEADER), 'a.csv'))).toBe(
        'NO_ROWS',
      );
      expect(await fileError(parseImportFile(csv('', ' , '), 'a.csv'))).toBe(
        'NO_ROWS',
      );
    });

    it('columnas obligatorias faltantes, indicando cuáles', async () => {
      await expect(
        parseImportFile(csv('sku,quantity', 'A,1'), 'a.csv'),
      ).rejects.toThrow(/unit_cost/);
      await expect(
        parseImportFile(csv('quantity,unit_cost', '1,1'), 'a.csv'),
      ).rejects.toThrow(/sku o barcode/);
      expect(
        await fileError(parseImportFile(csv('foo,bar', '1,2'), 'a.csv')),
      ).toBe('MISSING_COLUMNS');
    });

    it('basta con barcode como columna de producto', async () => {
      const { rows } = await parseImportFile(
        csv('barcode,quantity,unit_cost', '77,1,1'),
        'a.csv',
      );
      expect(rows[0]).toMatchObject({ barcode: '77', errors: [] });
    });

    it('columnas repetidas (también por alias)', async () => {
      expect(
        await fileError(
          parseImportFile(
            csv('sku,quantity,cantidad,unit_cost', 'A,1,2,3'),
            'a.csv',
          ),
        ),
      ).toBe('DUPLICATE_COLUMNS');
    });

    it('formato no admitido, .xls antiguo y xlsx dañado', async () => {
      expect(
        await fileError(parseImportFile(Buffer.from('%PDF-1.4'), 'a.pdf')),
      ).toBe('UNSUPPORTED_FORMAT');
      const xls = Buffer.concat([
        Buffer.from([0xd0, 0xcf, 0x11, 0xe0]),
        Buffer.alloc(64),
      ]);
      await expect(parseImportFile(xls, 'a.xls')).rejects.toThrow(/\.xlsx/);
      const broken = Buffer.concat([
        Buffer.from([0x50, 0x4b, 0x03, 0x04]),
        Buffer.from('basura que no es un zip'),
      ]);
      expect(await fileError(parseImportFile(broken, 'a.xlsx'))).toBe(
        'CORRUPT_FILE',
      );
    });

    it('demasiado grande o con demasiadas filas', async () => {
      expect(
        await fileError(
          parseImportFile(Buffer.alloc(5 * 1024 * 1024 + 1, 'a'), 'a.csv'),
        ),
      ).toBe('FILE_TOO_LARGE');
      const lines = Array.from({ length: MAX_IMPORT_ROWS + 1 }, () => 'A,1,1');
      expect(
        await fileError(
          parseImportFile(csv('sku,quantity,unit_cost', ...lines), 'a.csv'),
        ),
      ).toBe('TOO_MANY_ROWS');
      const max = Array.from({ length: MAX_IMPORT_ROWS }, () => 'A,1,1');
      expect(
        (await parseImportFile(csv('sku,quantity,unit_cost', ...max), 'a.csv'))
          .rows,
      ).toHaveLength(MAX_IMPORT_ROWS);
    });
  });
});

describe('parseImportFile · XLSX', () => {
  it('lee números, texto y fechas de celda, y ya no confunde el código numérico', async () => {
    const buffer = await xlsx([
      [
        'sku',
        'barcode',
        'quantity',
        'unit_cost',
        'expiration_date',
        'manufactured_date',
      ],
      [
        'A',
        7701234567890,
        12,
        2500.5,
        new Date(Date.UTC(2030, 5, 30)),
        '20/11/2026',
      ],
    ]);
    const { format, rows } = await parseImportFile(buffer, 'plantilla.xlsx');
    expect(format).toBe('xlsx');
    expect(rows[0]).toEqual({
      row: 2,
      sku: 'A',
      barcode: '7701234567890',
      lotCode: undefined,
      quantity: 12,
      unitCost: 2500.5,
      expirationDate: '2030-06-30',
      manufacturedDate: '2026-11-20',
      extraAttributes: undefined,
      reference: undefined,
      errors: [],
    });
  });

  it('lee la hoja «Existencias» aunque no sea la primera, y no toma hojas ocultas', async () => {
    const workbook = new ExcelJS.Workbook();
    const notes = workbook.addWorksheet('Notas');
    notes.addRow(['esto no es la plantilla']);
    const data = workbook.addWorksheet('existencias');
    data.addRow(['sku', 'quantity', 'unit_cost']);
    data.addRow(['B', 3, 9]);
    const { rows } = await parseImportFile(
      Buffer.from(await workbook.xlsx.writeBuffer()),
      'a.xlsx',
    );
    expect(rows.map((r) => r.sku)).toEqual(['B']);
  });

  it('usa el resultado de las fórmulas y reporta valores de error de celda', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Existencias');
    sheet.addRow(['sku', 'quantity', 'unit_cost']);
    sheet.addRow(['A', { formula: '2+3', result: 5 }, 10]);
    sheet.addRow(['B', { error: '#DIV/0!' }, 10]);
    const { rows } = await parseImportFile(
      Buffer.from(await workbook.xlsx.writeBuffer()),
      'a.xlsx',
    );
    expect(rows[0]).toMatchObject({ quantity: 5, errors: [] });
    expect(rows[1].errors.map((e) => e.code)).toEqual(['INVALID_QUANTITY']);
  });

  it('un número decimal o fecha serial donde va un código es un error de fila', async () => {
    const { rows } = await parseImportFile(
      await xlsx([
        ['sku', 'quantity', 'unit_cost'],
        [12.5, 1, 1],
      ]),
      'a.xlsx',
    );
    expect(rows[0].errors.map((e) => [e.field, e.code])).toEqual([
      ['sku', 'INVALID_VALUE'],
    ]);
  });
});

describe('plantillas generadas', () => {
  it('el CSV de plantilla solo trae encabezado y no se puede importar vacío', async () => {
    await expect(
      parseImportFile(buildTemplateCsv(), 'plantilla.csv'),
    ).rejects.toThrow(/filas de datos/);
  });

  it('el XLSX de plantilla, con ejemplos, se lee sin errores', async () => {
    const { rows, format } = await parseImportFile(
      await buildTemplateXlsx(EXAMPLE_ROWS),
      'ejemplo.xlsx',
    );
    expect(format).toBe('xlsx');
    expect(rows).toHaveLength(EXAMPLE_ROWS.length);
    expect(rows.flatMap((r) => r.errors)).toEqual([]);
  });

  it('el CSV de ejemplo se lee sin errores y deja igual que el XLSX', async () => {
    const fromCsv = await parseImportFile(
      buildTemplateCsv(EXAMPLE_ROWS),
      'ejemplo.csv',
    );
    const fromXlsx = await parseImportFile(
      await buildTemplateXlsx(EXAMPLE_ROWS),
      'ejemplo.xlsx',
    );
    expect(fromCsv.rows.flatMap((r) => r.errors)).toEqual([]);
    expect(fromCsv.rows).toEqual(fromXlsx.rows);
  });
});
