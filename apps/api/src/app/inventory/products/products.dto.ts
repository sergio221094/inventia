import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  IsPositive,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { MaxJsonSize, Trim } from '../../common/fields';

/** Valor de venta: positivo, máximo 2 decimales (numeric(14,2)). */
const SalePrice = (): PropertyDecorator => (target, key) => {
  IsNumber(
    { maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false },
    { message: 'El valor de venta debe ser un número con máximo 2 decimales.' },
  )(target, key);
  IsPositive({ message: 'El valor de venta debe ser mayor que 0.' })(
    target,
    key,
  );
  Max(999_999_999_999, { message: 'El valor de venta es demasiado alto.' })(
    target,
    key,
  );
};

const BARCODE = /^[A-Za-z0-9._-]{1,64}$/;
const BARCODE_MESSAGE =
  'El código de barras debe tener de 1 a 64 caracteres: letras, números, punto, guion o guion bajo.';

/** Omitir un campo lo deja igual; enviarlo en null se rechaza. */
const Optional = () => ValidateIf((_, value) => value !== undefined);

export class CreateProductDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Obligatorio para el administrador global.',
  })
  @IsOptional()
  @IsUUID(undefined, { message: 'tenantId debe ser un UUID.' })
  tenantId?: string;

  @ApiProperty({ example: 'LECHE-1L' })
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'El SKU es obligatorio.' })
  @MaxLength(64)
  sku!: string;

  @ApiProperty({ example: 'Leche entera 1L' })
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'El nombre es obligatorio.' })
  @MaxLength(200)
  name!: string;

  @ApiPropertyOptional({ example: '7701234567890' })
  @Trim()
  @IsOptional()
  @Matches(BARCODE, { message: BARCODE_MESSAGE })
  barcode?: string;

  @ApiPropertyOptional()
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @ApiPropertyOptional({ example: 'unit', description: 'Unidad de medida.' })
  @Trim()
  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'La unidad no puede estar vacía.' })
  @MaxLength(20)
  unit?: string;

  @ApiPropertyOptional({
    description: 'Cada ingreso exigirá fecha de vencimiento.',
  })
  @IsOptional()
  @IsBoolean({ message: 'tracksExpiration debe ser true o false.' })
  tracksExpiration?: boolean;

  @ApiPropertyOptional({ description: 'Cada ingreso exigirá código de lote.' })
  @IsOptional()
  @IsBoolean({ message: 'tracksLots debe ser true o false.' })
  tracksLots?: boolean;

  @ApiPropertyOptional({ example: { marca: 'Alpina' } })
  @IsOptional()
  @IsObject({ message: 'attributes debe ser un objeto.' })
  @MaxJsonSize(4000)
  attributes?: Record<string, unknown>;

  @ApiProperty({
    example: 4500,
    description:
      'Valor de venta inicial. Después solo se cambia con PUT /products/{id}/price.',
  })
  @SalePrice()
  salePrice!: number;
}

/**
 * Datos generales del producto. El valor de venta NO está aquí a propósito: se
 * cambia con su propio endpoint para dejar historial.
 */
export class UpdateProductDto {
  @ApiPropertyOptional()
  @Trim()
  @Optional()
  @IsString()
  @IsNotEmpty({ message: 'El SKU es obligatorio.' })
  @MaxLength(64)
  sku?: string;

  @ApiPropertyOptional()
  @Trim()
  @Optional()
  @IsString()
  @IsNotEmpty({ message: 'El nombre es obligatorio.' })
  @MaxLength(200)
  name?: string;

  @ApiPropertyOptional({
    nullable: true,
    description: 'null borra el código de barras.',
  })
  @Trim()
  @IsOptional()
  @Matches(BARCODE, { message: BARCODE_MESSAGE })
  barcode?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string | null;

  @ApiPropertyOptional()
  @Trim()
  @Optional()
  @IsString()
  @IsNotEmpty({ message: 'La unidad no puede estar vacía.' })
  @MaxLength(20)
  unit?: string;

  @ApiPropertyOptional()
  @Optional()
  @IsBoolean({ message: 'tracksExpiration debe ser true o false.' })
  tracksExpiration?: boolean;

  @ApiPropertyOptional()
  @Optional()
  @IsBoolean({ message: 'tracksLots debe ser true o false.' })
  tracksLots?: boolean;

  @ApiPropertyOptional({ description: 'Reemplaza los atributos completos.' })
  @Optional()
  @IsObject({ message: 'attributes debe ser un objeto.' })
  @MaxJsonSize(4000)
  attributes?: Record<string, unknown>;
}

const toBoolean = ({ value }: { value: unknown }) =>
  value === 'true' ? true : value === 'false' ? false : value;

export class ListProductsQuery {
  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Solo el inventario de esa sede. Sin él, se suma el de todas las sedes del comercio.',
  })
  @IsOptional()
  @IsUUID(undefined, { message: 'pointOfSaleId debe ser un UUID.' })
  pointOfSaleId?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Solo administrador global.',
  })
  @IsOptional()
  @IsUUID(undefined, { message: 'tenantId debe ser un UUID.' })
  tenantId?: string;

  @ApiPropertyOptional({
    description: 'Busca en nombre, SKU y código de barras.',
  })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional()
  @Transform(toBoolean)
  @IsOptional()
  @IsBoolean({ message: 'active debe ser true o false.' })
  active?: boolean;

  @ApiPropertyOptional({ default: 50, maximum: 200 })
  @Type(() => Number)
  @IsOptional()
  @IsInt({ message: 'limit debe ser un entero.' })
  @Min(1)
  @Max(200)
  limit?: number;

  @ApiPropertyOptional({ default: 0 })
  @Type(() => Number)
  @IsOptional()
  @IsInt({ message: 'offset debe ser un entero.' })
  @Min(0)
  offset?: number;
}

export class ProductDetailQuery {
  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Solo el inventario de esa sede. Sin él, se suma el de todas las sedes del comercio.',
  })
  @IsOptional()
  @IsUUID(undefined, { message: 'pointOfSaleId debe ser un UUID.' })
  pointOfSaleId?: string;

  @ApiPropertyOptional({ description: 'Incluye también los lotes agotados.' })
  @Transform(toBoolean)
  @IsOptional()
  @IsBoolean({ message: 'includeDepleted debe ser true o false.' })
  includeDepleted?: boolean;
}

/** Resolver un producto escaneado: por código de barras o SKU. */
export class LookupProductQuery extends ProductDetailQuery {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Solo administrador global.',
  })
  @IsOptional()
  @IsUUID(undefined, { message: 'tenantId debe ser un UUID.' })
  tenantId?: string;

  @ApiPropertyOptional({
    description:
      'Lo que leyó el lector: se busca como código de barras y, si no existe, como SKU.',
  })
  @Trim()
  @IsOptional()
  @IsNotEmpty()
  @MaxLength(64)
  code?: string;

  @ApiPropertyOptional()
  @Trim()
  @IsOptional()
  @IsNotEmpty()
  @MaxLength(64)
  sku?: string;

  @ApiPropertyOptional()
  @Trim()
  @IsOptional()
  @IsNotEmpty()
  @MaxLength(64)
  barcode?: string;
}

export class ProductStatusDto {
  @ApiProperty({ example: false })
  @IsBoolean({ message: 'active debe ser true o false.' })
  active!: boolean;
}

export class ChangePriceDto {
  @ApiProperty({ example: 4900, description: 'Nuevo valor de venta.' })
  @SalePrice()
  salePrice!: number;

  @ApiPropertyOptional({
    example: 'Ajuste de precio del proveedor',
    description: 'Motivo del cambio; queda en el historial.',
  })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;
}

export class ProductUnitsQuery {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Solo administrador global.',
  })
  @IsOptional()
  @IsUUID(undefined, { message: 'tenantId debe ser un UUID.' })
  tenantId?: string;
}
