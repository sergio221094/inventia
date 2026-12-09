import * as ExcelJS from 'exceljs';
import {
  ImportFileError,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_ROWS,
  normalizeHeader,
  toColumn,
  type ImportColumn,
  type RowIssue,
} from './columns';
import { decodeCsv, parseCsv } from './csv';

export type ImportFormat = 'xlsx' | 'csv';
type Cell = string | number | boolean | Date | null;

/** Fila ya leída y normalizada. Si `errors` no está vacío, no se intenta importar. */
export interface ParsedImportRow {
  /** Número de fila en el archivo (el encabezado es la fila 1). */
  row: number;
  sku?: string;
  barcode?: string;
  lotCode?: string;
  quantity?: number;
  unitCost?: number;
  expirationDate?: string;
  manufacturedDate?: string;
  extraAttributes?: Record<string, unknown>;
  reference?: string;
  errors: RowIssue[];
}

export interface ParsedImport {
  format: ImportFormat;
  rows: ParsedImportRow[];
  /** Columnas del archivo que no forman parte de la plantilla (se ignoran). */
  ignoredColumns: string[];
}

const XLSX_MAGIC = [0x50, 0x4b, 0x03, 0x04]; // PK..
const XLS_MAGIC = [0xd0, 0xcf, 0x11, 0xe0]; // formato .xls antiguo

const startsWith = (buffer: Buffer, magic: number[]) =>
  magic.every((byte, i) => buffer[i] === byte);

// ---------- Lectura del archivo a una matriz de celdas ----------

interface Grid {
  format: ImportFormat;
  /** [número de fila, celdas] sin las filas vacías. */
  lines: [number, Cell[]][];
}

function cellValue(value: ExcelJS.CellValue): Cell {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value;
  if (typeof value === 'object') {
    if ('result' in value) return cellValue(value.result as ExcelJS.CellValue);
    if ('richText' in value) return value.richText.map((t) => t.text).join('');
    if ('text' in value) return String(value.text);
    if ('error' in value) return String(value.error);
    return null;
  }
  return value;
}

async function readXlsx(buffer: Buffer): Promise<Grid> {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  } catch {
    throw new ImportFileError(
      'CORRUPT_FILE',
      'No se pudo leer el archivo Excel: está dañado o no es un .xlsx válido.',
    );
  }
  const sheets = workbook.worksheets.filter((s) => s.state === 'visible');
  const sheet =
    sheets.find((s) => normalizeHeader(s.name) === 'existencias') ?? sheets[0];
  if (!sheet) {
    throw new ImportFileError('NO_ROWS', 'El libro de Excel no tiene hojas.');
  }

  const lines: [number, Cell[]][] = [];
  const width = sheet.columnCount;
  sheet.eachRow({ includeEmpty: false }, (row, number) => {
    const cells: Cell[] = [];
    for (let c = 1; c <= width; c++)
      cells.push(cellValue(row.getCell(c).value));
    if (cells.some((cell) => !isBlank(cell))) lines.push([number, cells]);
    // Corta pronto: no tiene sentido leer un archivo enorme para rechazarlo.
    if (lines.length > MAX_IMPORT_ROWS + 1) {
      throw new ImportFileError(
        'TOO_MANY_ROWS',
        `El archivo supera el máximo de ${MAX_IMPORT_ROWS} filas.`,
      );
    }
  });
  return { format: 'xlsx', lines };
}

function readCsv(buffer: Buffer): Grid {
  const lines: [number, Cell[]][] = [];
  parseCsv(decodeCsv(buffer)).forEach((cells, index) => {
    if (cells.some((cell) => !isBlank(cell))) lines.push([index + 1, cells]);
  });
  return { format: 'csv', lines };
}

function isBlank(cell: Cell): boolean {
  return cell === null || (typeof cell === 'string' && cell.trim() === '');
}

// ---------- Lectura de cada campo ----------

const MAX_TEXT = 64;
const MAX_REFERENCE = 120;
const MAX_ATTRIBUTES_JSON = 4000;
const MAX_QUANTITY = 1_000_000;

type Issues = RowIssue[];

function textField(
  cell: Cell,
  field: ImportColumn,
  max: number,
  issues: Issues,
): string | undefined {
  if (isBlank(cell)) return undefined;
  let text: string;
  if (typeof cell === 'string') text = cell.trim();
  else if (typeof cell === 'number' && Number.isSafeInteger(cell)) {
    // Excel guarda los códigos numéricos como número.
    text = String(cell);
  } else {
    issues.push({
      field,
      code: 'INVALID_VALUE',
      message: `${field}: el valor debe ser texto (en Excel, da formato Texto a la columna).`,
    });
    return undefined;
  }
  if (text.length > max) {
    issues.push({
      field,
      code: 'VALUE_TOO_LONG',
      message: `${field}: máximo ${max} caracteres.`,
    });
    return undefined;
  }
  return text;
}

function quantityField(cell: Cell, issues: Issues): number | undefined {
  if (isBlank(cell)) {
    issues.push({
      field: 'quantity',
      code: 'QUANTITY_REQUIRED',
      message: 'quantity es obligatoria.',
    });
    return undefined;
  }
  let value = NaN;
  if (typeof cell === 'number') value = cell;
  else if (typeof cell === 'string' && /^\d+(\.0+)?$/.test(cell.trim())) {
    value = Number(cell.trim());
  }
  if (!Number.isInteger(value) || value < 1 || value > MAX_QUANTITY) {
    issues.push({
      field: 'quantity',
      code: 'INVALID_QUANTITY',
      message: `quantity debe ser un entero entre 1 y ${MAX_QUANTITY} (se recibió "${cellText(cell)}").`,
    });
    return undefined;
  }
  return value;
}

function costField(cell: Cell, issues: Issues): number | undefined {
  if (isBlank(cell)) {
    issues.push({
      field: 'unit_cost',
      code: 'UNIT_COST_REQUIRED',
      message: 'unit_cost es obligatorio.',
    });
    return undefined;
  }
  let value = NaN;
  if (typeof cell === 'number') {
    // Hasta 4 decimales, tolerando el ruido del punto flotante.
    if (Math.abs(cell * 1e4 - Math.round(cell * 1e4)) < 1e-6) value = cell;
  } else if (
    typeof cell === 'string' &&
    /^\d+([.,]\d{1,4})?$/.test(cell.trim())
  ) {
    value = Number(cell.trim().replace(',', '.'));
  }
  if (!Number.isFinite(value) || value < 0 || value >= 1e10) {
    issues.push({
      field: 'unit_cost',
      code: 'INVALID_UNIT_COST',
      message: `unit_cost debe ser un número mayor o igual a 0 con máximo 4 decimales (se recibió "${cellText(cell)}").`,
    });
    return undefined;
  }
  return value;
}

function isRealDate(y: number, m: number, d: number): boolean {
  const date = new Date(Date.UTC(y, m - 1, d));
  return (
    y >= 1900 &&
    y <= 2200 &&
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  );
}

const iso = (y: number, m: number, d: number) =>
  `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/** AAAA-MM-DD, DD/MM/AAAA (día primero) o una celda de fecha de Excel. */
function dateField(
  cell: Cell,
  field: ImportColumn,
  issues: Issues,
): string | undefined {
  if (isBlank(cell)) return undefined;
  let result: string | undefined;
  if (cell instanceof Date && !Number.isNaN(cell.getTime())) {
    // ExcelJS entrega las fechas a medianoche UTC.
    const [y, m, d] = [
      cell.getUTCFullYear(),
      cell.getUTCMonth() + 1,
      cell.getUTCDate(),
    ];
    if (isRealDate(y, m, d)) result = iso(y, m, d);
  } else if (typeof cell === 'string') {
    const text = cell.trim();
    let match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    if (match && isRealDate(+match[1], +match[2], +match[3])) {
      result = iso(+match[1], +match[2], +match[3]);
    }
    match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text);
    if (match && isRealDate(+match[3], +match[2], +match[1])) {
      result = iso(+match[3], +match[2], +match[1]);
    }
  }
  if (!result) {
    issues.push({
      field,
      code: 'INVALID_DATE',
      message: `${field}: fecha inválida "${cellText(cell)}"; usa AAAA-MM-DD o DD/MM/AAAA.`,
    });
  }
  return result;
}

/** JSON (`{"proveedor":"ACME"}`) o pares `clave=valor|clave2=valor2`. */
function attributesField(
  cell: Cell,
  issues: Issues,
): Record<string, unknown> | undefined {
  if (isBlank(cell)) return undefined;
  const fail = (detail: string) => {
    issues.push({
      field: 'extra_attributes',
      code: 'INVALID_ATTRIBUTES',
      message: `extra_attributes: ${detail}`,
    });
    return undefined;
  };
  if (typeof cell !== 'string') {
    return fail('debe ser texto: JSON o pares clave=valor separados por "|".');
  }
  const text = cell.trim();
  let result: Record<string, unknown>;
  if (text.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return fail('el JSON debe ser un objeto.');
      }
      result = parsed as Record<string, unknown>;
    } catch {
      return fail('JSON inválido.');
    }
  } else {
    result = {};
    for (const pair of text.split('|')) {
      const at = pair.indexOf('=');
      const key = at < 0 ? '' : pair.slice(0, at).trim();
      if (!key || key.length > MAX_TEXT) {
        return fail(`"${pair.trim()}" no tiene la forma clave=valor.`);
      }
      result[key] = pair.slice(at + 1).trim();
    }
  }
  if (JSON.stringify(result).length > MAX_ATTRIBUTES_JSON) {
    return fail(
      `es demasiado grande (máximo ${MAX_ATTRIBUTES_JSON} caracteres).`,
    );
  }
  return result;
}

function cellText(cell: Cell): string {
  if (cell instanceof Date) return cell.toISOString().slice(0, 10);
  return String(cell ?? '');
}

// ---------- Archivo → filas ----------

/**
 * Lee un `.xlsx` o `.csv` y devuelve sus filas normalizadas. Los problemas de
 * una fila quedan en `errors`; los del archivo (columnas faltantes, formato,
 * demasiadas filas) lanzan `ImportFileError`.
 */
export async function parseImportFile(
  buffer: Buffer,
  fileName: string,
): Promise<ParsedImport> {
  if (!buffer.length) {
    throw new ImportFileError('EMPTY_FILE', 'El archivo está vacío.');
  }
  if (buffer.length > MAX_IMPORT_BYTES) {
    throw new ImportFileError(
      'FILE_TOO_LARGE',
      `El archivo supera el máximo de ${MAX_IMPORT_BYTES / 1024 / 1024} MB.`,
    );
  }

  const extension = /\.([^.]+)$/.exec(fileName.toLowerCase())?.[1];
  let grid: Grid;
  if (startsWith(buffer, XLSX_MAGIC)) {
    grid = await readXlsx(buffer);
  } else if (startsWith(buffer, XLS_MAGIC)) {
    throw new ImportFileError(
      'UNSUPPORTED_FORMAT',
      'El formato .xls antiguo no se admite: guárdalo como .xlsx o .csv.',
    );
  } else if (extension === 'csv' || extension === 'txt') {
    grid = readCsv(buffer);
  } else {
    throw new ImportFileError(
      'UNSUPPORTED_FORMAT',
      'Formato no admitido: sube un archivo .xlsx o .csv.',
    );
  }

  const [header, ...data] = grid.lines;
  if (!header) {
    throw new ImportFileError('NO_ROWS', 'El archivo no tiene encabezados.');
  }

  // Columna de la plantilla → posición en el archivo.
  const position = new Map<ImportColumn, number>();
  const ignoredColumns: string[] = [];
  const duplicated = new Set<string>();
  header[1].forEach((cell, index) => {
    if (isBlank(cell)) return;
    const column = toColumn(cellText(cell));
    if (!column) ignoredColumns.push(cellText(cell).trim());
    else if (position.has(column)) duplicated.add(column);
    else position.set(column, index);
  });
  if (duplicated.size) {
    throw new ImportFileError(
      'DUPLICATE_COLUMNS',
      `Columnas repetidas: ${[...duplicated].join(', ')}.`,
    );
  }
  const missing = [
    ...(position.has('sku') || position.has('barcode')
      ? []
      : ['sku o barcode']),
    ...(['quantity', 'unit_cost'] as const).filter((c) => !position.has(c)),
  ];
  if (missing.length) {
    throw new ImportFileError(
      'MISSING_COLUMNS',
      `Faltan columnas obligatorias: ${missing.join(', ')}.`,
    );
  }
  if (!data.length) {
    throw new ImportFileError('NO_ROWS', 'El archivo no tiene filas de datos.');
  }
  if (data.length > MAX_IMPORT_ROWS) {
    throw new ImportFileError(
      'TOO_MANY_ROWS',
      `El archivo tiene ${data.length} filas y el máximo es ${MAX_IMPORT_ROWS}.`,
    );
  }

  const rows = data.map(([number, cells]): ParsedImportRow => {
    const get = (column: ImportColumn): Cell => {
      const at = position.get(column);
      return at === undefined ? null : (cells[at] ?? null);
    };
    const errors: Issues = [];
    const row: ParsedImportRow = {
      row: number,
      sku: textField(get('sku'), 'sku', MAX_TEXT, errors),
      barcode: textField(get('barcode'), 'barcode', MAX_TEXT, errors),
      lotCode: textField(get('lot_code'), 'lot_code', MAX_TEXT, errors),
      quantity: quantityField(get('quantity'), errors),
      unitCost: costField(get('unit_cost'), errors),
      expirationDate: dateField(
        get('expiration_date'),
        'expiration_date',
        errors,
      ),
      manufacturedDate: dateField(
        get('manufactured_date'),
        'manufactured_date',
        errors,
      ),
      extraAttributes: attributesField(get('extra_attributes'), errors),
      reference: textField(
        get('reference'),
        'reference',
        MAX_REFERENCE,
        errors,
      ),
      errors,
    };
    if (
      !row.sku &&
      !row.barcode &&
      !errors.some((e) => e.field === 'sku' || e.field === 'barcode')
    ) {
      errors.unshift({
        field: 'sku',
        code: 'PRODUCT_REQUIRED',
        message: 'Indica el producto con sku o barcode.',
      });
    }
    if (
      row.expirationDate &&
      row.manufacturedDate &&
      row.expirationDate < row.manufacturedDate
    ) {
      errors.push({
        field: 'expiration_date',
        code: 'INVALID_DATE',
        message: 'expiration_date no puede ser anterior a manufactured_date.',
      });
    }
    return row;
  });

  return { format: grid.format, rows, ignoredColumns };
}
