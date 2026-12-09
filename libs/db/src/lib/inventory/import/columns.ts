/**
 * Plantilla de importación de existencias. Una fila = una entrada de mercancía
 * (equivale a un `POST /stock/receipts`).
 */
export const IMPORT_COLUMNS = [
  'sku',
  'barcode',
  'lot_code',
  'quantity',
  'unit_cost',
  'expiration_date',
  'manufactured_date',
  'extra_attributes',
  'reference',
] as const;
export type ImportColumn = (typeof IMPORT_COLUMNS)[number];

export const MAX_IMPORT_ROWS = 2000;
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

/** Nombres alternativos en español; se comparan sin tildes ni mayúsculas. */
const ALIASES: Record<string, ImportColumn> = {
  codigo_de_barras: 'barcode',
  codigo_barras: 'barcode',
  ean: 'barcode',
  lote: 'lot_code',
  codigo_de_lote: 'lot_code',
  codigo_lote: 'lot_code',
  cantidad: 'quantity',
  costo: 'unit_cost',
  costo_unitario: 'unit_cost',
  fecha_de_vencimiento: 'expiration_date',
  fecha_vencimiento: 'expiration_date',
  vencimiento: 'expiration_date',
  fecha_de_fabricacion: 'manufactured_date',
  fecha_fabricacion: 'manufactured_date',
  fabricacion: 'manufactured_date',
  atributos_extra: 'extra_attributes',
  atributos: 'extra_attributes',
  referencia: 'reference',
};

/** "Fecha de Vencimiento " → "fecha_de_vencimiento" */
export function normalizeHeader(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function toColumn(raw: string): ImportColumn | undefined {
  const name = normalizeHeader(raw);
  if ((IMPORT_COLUMNS as readonly string[]).includes(name)) {
    return name as ImportColumn;
  }
  return ALIASES[name];
}

/** Error que invalida el archivo completo (no una fila). */
export type ImportFileErrorCode =
  | 'EMPTY_FILE'
  | 'FILE_TOO_LARGE'
  | 'UNSUPPORTED_FORMAT'
  | 'CORRUPT_FILE'
  | 'MISSING_COLUMNS'
  | 'DUPLICATE_COLUMNS'
  | 'NO_ROWS'
  | 'TOO_MANY_ROWS';

export class ImportFileError extends Error {
  constructor(
    readonly code: ImportFileErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'ImportFileError';
  }
}

/** Problema de una fila; `field` es el nombre canónico de la columna. */
export interface RowIssue {
  field?: ImportColumn;
  code: string;
  message: string;
}
