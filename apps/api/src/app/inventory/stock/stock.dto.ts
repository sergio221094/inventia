import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { MaxJsonSize, Trim } from '../../common/fields';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_MESSAGE = (field: string) =>
  `${field} debe tener el formato AAAA-MM-DD.`;

export const MAX_BATCH_ITEMS = 200;
export const MAX_UNIT_CODES = 2000;

/** Un ingreso: qué producto, cuánto y en qué lote. */
export class ReceiptItemDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Identifica el producto (usa solo uno: productId, sku o barcode).',
  })
  @IsOptional()
  @IsUUID(undefined, { message: 'productId debe ser un UUID.' })
  productId?: string;

  @ApiPropertyOptional({ example: 'LECHE-1L' })
  @Trim()
  @IsOptional()
  @IsNotEmpty({ message: 'El SKU no puede estar vacío.' })
  @MaxLength(64)
  sku?: string;

  @ApiPropertyOptional({
    example: '7701234567890',
    description: 'Lo que leyó el lector.',
  })
  @Trim()
  @IsOptional()
  @IsNotEmpty({ message: 'El código de barras no puede estar vacío.' })
  @MaxLength(64)
  barcode?: string;

  @ApiProperty({
    example: 12,
    description: 'Unidades que entran (entero positivo).',
  })
  @IsInt({ message: 'quantity debe ser un entero.' })
  @Min(1, { message: 'quantity debe ser mayor que 0.' })
  @Max(1_000_000)
  quantity!: number;

  @ApiPropertyOptional({
    example: 2500.5,
    description:
      'Costo unitario directo (hasta 4 decimales). Indica este o lotCost, no ambos. Obligatorio uno de los dos, salvo que se indique lotId: entonces se usa el costo del lote. El costo unitario debe ser menor que el valor de venta del producto (409 si no deja margen).',
  })
  @IsOptional()
  @IsNumber(
    { maxDecimalPlaces: 4, allowNaN: false, allowInfinity: false },
    { message: 'unitCost debe ser un número con máximo 4 decimales.' },
  )
  @Min(0, { message: 'unitCost no puede ser negativo.' })
  @Max(9_999_999_999)
  unitCost?: number;

  @ApiPropertyOptional({
    example: 360000,
    description:
      'Lo pagado por toda la tanda (hasta 2 decimales). El costo unitario se calcula como (lotCost + additionalCosts) / quantity.',
  })
  @IsOptional()
  @IsNumber(
    { maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false },
    { message: 'lotCost debe ser un número con máximo 2 decimales.' },
  )
  @Min(0, { message: 'lotCost no puede ser negativo.' })
  @Max(999_999_999_999)
  lotCost?: number;

  @ApiPropertyOptional({
    example: 10000,
    description:
      'Envío, fletes y demás costos de la tanda (hasta 2 decimales). Solo junto con lotCost; por defecto 0.',
  })
  @IsOptional()
  @IsNumber(
    { maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false },
    { message: 'additionalCosts debe ser un número con máximo 2 decimales.' },
  )
  @Min(0, { message: 'additionalCosts no puede ser negativo.' })
  @Max(999_999_999_999)
  additionalCosts?: number;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Suma a este lote existente del producto. No se combina con lotCode.',
  })
  @IsOptional()
  @IsUUID(undefined, { message: 'lotId debe ser un UUID.' })
  lotId?: string;

  @ApiPropertyOptional({
    example: 'L2026-045',
    description:
      'Código del lote: si existe con el mismo costo y vencimiento se suma; si no existe se crea. Si se omite, se reutiliza o se genera uno.',
  })
  @Trim()
  @IsOptional()
  @IsNotEmpty({ message: 'lotCode no puede estar vacío.' })
  @MaxLength(64)
  lotCode?: string;

  @ApiPropertyOptional({ example: '2027-03-01', nullable: true })
  @IsOptional()
  @Matches(DATE, { message: DATE_MESSAGE('expirationDate') })
  expirationDate?: string | null;

  @ApiPropertyOptional({ example: '2026-11-20', nullable: true })
  @IsOptional()
  @Matches(DATE, { message: DATE_MESSAGE('manufacturedDate') })
  manufacturedDate?: string | null;

  @ApiPropertyOptional({
    example: { proveedor: 'ACME' },
    description: 'Características adicionales del lote (solo al crearlo).',
  })
  @IsOptional()
  @IsObject({ message: 'extraAttributes debe ser un objeto.' })
  @MaxJsonSize(4000)
  extraAttributes?: Record<string, unknown>;

  @ApiPropertyOptional({
    example: '2026-12-09',
    description:
      'Fecha en que entró la mercancía (AAAA-MM-DD). Por defecto hoy; no puede ser futura.',
  })
  @IsOptional()
  @Matches(DATE, { message: DATE_MESSAGE('entryDate') })
  entryDate?: string;

  @ApiPropertyOptional({
    type: [String],
    example: ['7701234500011', '7701234500012'],
    description:
      'Opcional: código de barras de cada unidad física que entra. Pueden ser menos que la cantidad (el resto queda solo como cantidad) pero no más; no se repiten y son únicos en el comercio. Sin ellos, el ingreso es solo por cantidad.',
  })
  @IsOptional()
  @IsArray({ message: 'unitBarcodes debe ser una lista.' })
  @ArrayMaxSize(MAX_UNIT_CODES, {
    message: `Máximo ${MAX_UNIT_CODES} códigos por unidad en un ingreso.`,
  })
  @ArrayUnique({ message: 'unitBarcodes no puede tener códigos repetidos.' })
  @IsString({ each: true, message: 'Cada código por unidad debe ser texto.' })
  @IsNotEmpty({
    each: true,
    message: 'Los códigos por unidad no pueden estar vacíos.',
  })
  @MaxLength(64, {
    each: true,
    message: 'Cada código por unidad admite hasta 64 caracteres.',
  })
  unitBarcodes?: string[];

  @ApiPropertyOptional({
    example: 'FAC-1024',
    description: 'Factura u orden de compra.',
  })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  reference?: string;
}

export class CreateReceiptDto extends ReceiptItemDto {
  @ApiProperty({
    format: 'uuid',
    description:
      'Punto de venta (sede) que recibe las existencias. Cada sede tiene su inventario independiente.',
  })
  @IsUUID(undefined, { message: 'pointOfSaleId debe ser un UUID.' })
  pointOfSaleId!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Obligatorio para el administrador global.',
  })
  @IsOptional()
  @IsUUID(undefined, { message: 'tenantId debe ser un UUID.' })
  tenantId?: string;
}

export class CreateBatchReceiptDto {
  @ApiProperty({
    format: 'uuid',
    description:
      'Punto de venta (sede) que recibe las existencias. Cada sede tiene su inventario independiente.',
  })
  @IsUUID(undefined, { message: 'pointOfSaleId debe ser un UUID.' })
  pointOfSaleId!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Obligatorio para el administrador global.',
  })
  @IsOptional()
  @IsUUID(undefined, { message: 'tenantId debe ser un UUID.' })
  tenantId?: string;

  @ApiPropertyOptional({
    description: 'Referencia común; cada ítem puede traer la suya.',
  })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  reference?: string;

  @ApiProperty({
    type: [ReceiptItemDto],
    description: `De 1 a ${MAX_BATCH_ITEMS} ítems. Se aplican en orden y todos juntos: si uno falla, ninguno se guarda.`,
  })
  @IsArray({ message: 'items debe ser una lista.' })
  @ArrayMinSize(1, { message: 'Envía al menos un ítem.' })
  @ArrayMaxSize(MAX_BATCH_ITEMS, {
    message: `Máximo ${MAX_BATCH_ITEMS} ítems por solicitud.`,
  })
  @ValidateNested({ each: true })
  @Type(() => ReceiptItemDto)
  items!: ReceiptItemDto[];
}
