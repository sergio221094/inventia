import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Trim } from '../../common/fields';

export const IMPORT_MODES = ['strict', 'skip_invalid'] as const;
export type ImportModeValue = (typeof IMPORT_MODES)[number];

// En multipart todo llega como texto.
const toBoolean = ({ value }: { value: unknown }) =>
  value === 'true' ? true : value === 'false' ? false : value;

/** Campos de formulario que acompañan al archivo (`file`). */
export class ImportOptionsDto {
  @ApiProperty({
    format: 'uuid',
    description:
      'Punto de venta (sede) que recibe la mercancía del archivo. Cada sede tiene su inventario independiente.',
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
    enum: ['strict', 'skip_invalid'],
    default: 'strict',
    description:
      'strict: si alguna fila tiene error no se importa nada. skip_invalid: se importan las filas válidas y se informan las omitidas.',
  })
  @IsOptional()
  @IsIn(IMPORT_MODES, {
    message: `mode debe ser uno de: ${IMPORT_MODES.join(', ')}.`,
  })
  mode?: ImportModeValue;

  @ApiPropertyOptional({
    description:
      'Referencia por defecto de los movimientos (p. ej. orden de compra).',
  })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  reference?: string;

  @ApiPropertyOptional({
    description:
      'SHA-256 devuelto por la vista previa. Si el archivo cambió desde entonces, la importación se rechaza (409).',
  })
  @Trim()
  @IsOptional()
  @Matches(/^[a-f0-9]{64}$/, {
    message: 'expectedFileHash debe ser un SHA-256 en hexadecimal.',
  })
  expectedFileHash?: string;

  @ApiPropertyOptional({
    default: false,
    description:
      'Permite volver a importar un archivo idéntico a uno ya importado.',
  })
  @Transform(toBoolean)
  @IsOptional()
  @IsBoolean({ message: 'allowDuplicate debe ser true o false.' })
  allowDuplicate?: boolean;
}

export class TemplateQuery {
  @ApiPropertyOptional({ enum: ['xlsx', 'csv'], default: 'xlsx' })
  @IsOptional()
  @IsIn(['xlsx', 'csv'], { message: 'format debe ser xlsx o csv.' })
  format?: 'xlsx' | 'csv';

  @ApiPropertyOptional({
    default: false,
    description: 'Incluye filas de ejemplo (productos IMP-*).',
  })
  @Transform(toBoolean)
  @IsOptional()
  @IsBoolean({ message: 'examples debe ser true o false.' })
  examples?: boolean;
}

export class ListImportsQuery {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Solo administrador global.',
  })
  @IsOptional()
  @IsUUID(undefined, { message: 'tenantId debe ser un UUID.' })
  tenantId?: string;

  @ApiPropertyOptional({ default: 20, maximum: 100 })
  @Type(() => Number)
  @IsOptional()
  @IsInt({ message: 'limit debe ser un entero.' })
  @Min(1)
  @Max(100)
  limit?: number;

  @ApiPropertyOptional({ default: 0 })
  @Type(() => Number)
  @IsOptional()
  @IsInt({ message: 'offset debe ser un entero.' })
  @Min(0)
  offset?: number;
}

/** Cuerpo multipart documentado en Swagger. */
export class ImportUploadBody extends ImportOptionsDto {
  @ApiProperty({
    type: 'string',
    format: 'binary',
    description: 'Archivo .xlsx o .csv con la plantilla de importación.',
  })
  file!: unknown;
}
