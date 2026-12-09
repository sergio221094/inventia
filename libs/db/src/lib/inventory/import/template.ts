import * as ExcelJS from 'exceljs';
import { IMPORT_COLUMNS, MAX_IMPORT_ROWS, type ImportColumn } from './columns';

interface ColumnDoc {
  column: ImportColumn;
  required: string;
  format: string;
  example: string;
  note: string;
}

export const COLUMN_DOCS: ColumnDoc[] = [
  {
    column: 'sku',
    required: 'sku o barcode',
    format: 'Texto, hasta 64 caracteres',
    example: 'IMP-LECHE-1L',
    note: 'Identifica el producto. Si das sku y barcode, deben ser del mismo producto.',
  },
  {
    column: 'barcode',
    required: 'sku o barcode',
    format: 'Texto, hasta 64 caracteres',
    example: '7709990000011',
    note: 'Formatea la columna como Texto para no perder ceros a la izquierda.',
  },
  {
    column: 'lot_code',
    required: 'Si el producto maneja lotes',
    format: 'Texto, hasta 64 caracteres',
    example: 'L-2026-045',
    note: 'Si existe, suma a ese lote (mismo costo y fechas); si no, lo crea. Vacío: se reutiliza la misma tanda o se genera un código.',
  },
  {
    column: 'quantity',
    required: 'Sí',
    format: 'Entero de 1 a 1.000.000',
    example: '24',
    note: 'Unidades que entran.',
  },
  {
    column: 'unit_cost',
    required: 'Sí',
    format: 'Número ≥ 0, hasta 4 decimales',
    example: '2500.50',
    note: 'Costo unitario del lote. Un mismo lote no admite costos distintos.',
  },
  {
    column: 'expiration_date',
    required: 'Si el producto maneja vencimiento',
    format: 'AAAA-MM-DD o DD/MM/AAAA',
    example: '2030-06-30',
    note: 'No puede estar en el pasado.',
  },
  {
    column: 'manufactured_date',
    required: 'No',
    format: 'AAAA-MM-DD o DD/MM/AAAA',
    example: '2026-11-20',
    note: 'No puede ser posterior al vencimiento.',
  },
  {
    column: 'extra_attributes',
    required: 'No',
    format: 'JSON o clave=valor|clave=valor',
    example: 'proveedor=ACME|factura=FAC-1024',
    note: 'Características adicionales del lote; solo se guardan al crear el lote.',
  },
  {
    column: 'reference',
    required: 'No',
    format: 'Texto, hasta 120 caracteres',
    example: 'FAC-1024',
    note: 'Factura u orden de compra; queda en el movimiento.',
  },
];

/** Filas de ejemplo (coinciden con los productos IMP-* de la colección de Postman). */
export const EXAMPLE_ROWS: Record<ImportColumn, string>[] = [
  {
    sku: 'IMP-LECHE-1L',
    barcode: '',
    lot_code: '',
    quantity: '24',
    unit_cost: '2500.50',
    expiration_date: '',
    manufactured_date: '',
    extra_attributes: '',
    reference: 'FAC-2001',
  },
  {
    sku: '',
    barcode: '7709990000011',
    lot_code: '',
    quantity: '12',
    unit_cost: '2500.50',
    expiration_date: '',
    manufactured_date: '',
    extra_attributes: '',
    reference: 'FAC-2001',
  },
  {
    sku: 'IMP-LECHE-1L',
    barcode: '',
    lot_code: '',
    quantity: '6',
    unit_cost: '2700',
    expiration_date: '',
    manufactured_date: '',
    extra_attributes: '',
    reference: 'FAC-2002',
  },
  {
    sku: 'IMP-YOGUR-200G',
    barcode: '',
    lot_code: 'L-2026-045',
    quantity: '40',
    unit_cost: '1800',
    expiration_date: '2030-06-30',
    manufactured_date: '2026-11-20',
    extra_attributes: '{"proveedor":"Lácteos ACME","factura":"FAC-1024"}',
    reference: 'FAC-1024',
  },
  {
    sku: '',
    barcode: '7709990000028',
    lot_code: 'L-2026-045',
    quantity: '10',
    unit_cost: '1800',
    expiration_date: '30/06/2030',
    manufactured_date: '20/11/2026',
    extra_attributes: '',
    reference: 'FAC-1024',
  },
  {
    sku: 'IMP-ARROZ-1KG',
    barcode: '',
    lot_code: '',
    quantity: '100',
    unit_cost: '3200',
    expiration_date: '',
    manufactured_date: '',
    extra_attributes: 'marca=Diana|origen=Tolima',
    reference: 'FAC-2003',
  },
];

/** Ejemplo con errores a propósito, para probar la vista previa. */
export const EXAMPLE_ROWS_WITH_ERRORS: Record<ImportColumn, string>[] = [
  {
    sku: 'IMP-LECHE-1L',
    barcode: '',
    lot_code: '',
    quantity: '10',
    unit_cost: '2500.50',
    expiration_date: '',
    manufactured_date: '',
    extra_attributes: '',
    reference: '',
  },
  {
    sku: 'NO-EXISTE-999',
    barcode: '',
    lot_code: '',
    quantity: '5',
    unit_cost: '100',
    expiration_date: '',
    manufactured_date: '',
    extra_attributes: '',
    reference: '',
  },
  {
    sku: 'IMP-LECHE-1L',
    barcode: '',
    lot_code: '',
    quantity: '0',
    unit_cost: '100',
    expiration_date: '',
    manufactured_date: '',
    extra_attributes: '',
    reference: '',
  },
  {
    sku: 'IMP-LECHE-1L',
    barcode: '',
    lot_code: '',
    quantity: '3',
    unit_cost: '-50',
    expiration_date: '',
    manufactured_date: '',
    extra_attributes: '',
    reference: '',
  },
  {
    sku: 'IMP-YOGUR-200G',
    barcode: '',
    lot_code: 'L-ERR-1',
    quantity: '8',
    unit_cost: '1800',
    expiration_date: '31/02/2030',
    manufactured_date: '',
    extra_attributes: '',
    reference: '',
  },
  {
    sku: 'IMP-YOGUR-200G',
    barcode: '',
    lot_code: '',
    quantity: '8',
    unit_cost: '1800',
    expiration_date: '2030-06-30',
    manufactured_date: '',
    extra_attributes: '',
    reference: '',
  },
  {
    sku: 'IMP-YOGUR-200G',
    barcode: '',
    lot_code: 'L-ERR-2',
    quantity: '8',
    unit_cost: '1800',
    expiration_date: '',
    manufactured_date: '',
    extra_attributes: '',
    reference: '',
  },
  {
    sku: 'IMP-YOGUR-200G',
    barcode: '',
    lot_code: 'L-ERR-3',
    quantity: '4',
    unit_cost: '1800',
    expiration_date: '2030-06-30',
    manufactured_date: '',
    extra_attributes: '',
    reference: '',
  },
  {
    sku: 'IMP-YOGUR-200G',
    barcode: '',
    lot_code: 'L-ERR-3',
    quantity: '4',
    unit_cost: '2100',
    expiration_date: '2030-06-30',
    manufactured_date: '',
    extra_attributes: '',
    reference: '',
  },
  {
    sku: 'IMP-ARROZ-1KG',
    barcode: '7709990000011',
    lot_code: '',
    quantity: '2',
    unit_cost: '3200',
    expiration_date: '',
    manufactured_date: '',
    extra_attributes: '',
    reference: '',
  },
  {
    sku: '',
    barcode: '',
    lot_code: '',
    quantity: '2',
    unit_cost: '3200',
    expiration_date: '',
    manufactured_date: '',
    extra_attributes: '',
    reference: '',
  },
];

const csvField = (value: string) =>
  /[",;\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;

/** CSV con BOM (Excel abre bien las tildes). Sin filas: solo el encabezado. */
export function buildTemplateCsv(
  rows: Record<ImportColumn, string>[] = [],
): Buffer {
  const lines = [
    IMPORT_COLUMNS.join(','),
    ...rows.map((row) => IMPORT_COLUMNS.map((c) => csvField(row[c])).join(',')),
  ];
  return Buffer.from('\uFEFF' + lines.join('\r\n') + '\r\n', 'utf8');
}

const TEXT_COLUMNS: ImportColumn[] = [
  'sku',
  'barcode',
  'lot_code',
  'extra_attributes',
  'reference',
];
const DATE_COLUMNS: ImportColumn[] = ['expiration_date', 'manufactured_date'];

/**
 * Libro de Excel con la hoja «Existencias» (la que se importa) y «Instrucciones».
 * Las columnas de texto quedan con formato Texto para que Excel no altere códigos.
 */
export async function buildTemplateXlsx(
  rows: Record<ImportColumn, string>[] = [],
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Existencias', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  sheet.columns = IMPORT_COLUMNS.map((column) => ({
    header: column,
    key: column,
    width: Math.max(16, column.length + 4),
    style: TEXT_COLUMNS.includes(column) ? { numFmt: '@' } : {},
  }));
  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  sheet.getRow(1).fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF2563EB' },
  };
  for (const doc of COLUMN_DOCS) {
    sheet.getCell(1, IMPORT_COLUMNS.indexOf(doc.column) + 1).note =
      `${doc.required === 'Sí' ? 'Obligatoria' : doc.required}\n${doc.format}`;
  }

  for (const example of rows) {
    const values: Record<string, string | number | Date> = {};
    for (const column of IMPORT_COLUMNS) {
      const text = example[column];
      if (text === '') continue;
      if (column === 'quantity') values[column] = Number(text);
      else if (column === 'unit_cost') values[column] = Number(text);
      else values[column] = text;
    }
    sheet.addRow(values);
  }
  for (const column of DATE_COLUMNS) {
    sheet.getColumn(column).numFmt = '@';
  }

  const help = workbook.addWorksheet('Instrucciones');
  help.columns = [
    { header: 'Columna', key: 'column', width: 20 },
    { header: '¿Obligatoria?', key: 'required', width: 30 },
    { header: 'Formato', key: 'format', width: 34 },
    { header: 'Ejemplo', key: 'example', width: 34 },
    { header: 'Notas', key: 'note', width: 80 },
  ];
  help.getRow(1).font = { bold: true };
  COLUMN_DOCS.forEach((doc) => help.addRow(doc));
  help.addRow([]);
  [
    'Cada fila es una entrada de mercancía. Los encabezados no distinguen mayúsculas ni tildes.',
    `Máximo ${MAX_IMPORT_ROWS} filas y 5 MB por archivo. Se lee solo la hoja «Existencias» (o la primera hoja visible).`,
    'Primero valida el archivo (vista previa); la importación se hace en un segundo paso.',
  ].forEach((line) => help.addRow([line]));

  return Buffer.from(await workbook.xlsx.writeBuffer());
}
