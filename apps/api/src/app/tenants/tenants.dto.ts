import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { Trim } from '../common/fields';

export class CreateTenantDto {
  @ApiProperty({ example: 'Ferretería El Tornillo' })
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'El nombre del comercio es obligatorio.' })
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional({ example: '900123456-7', description: 'NIT o cédula' })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(30)
  taxId?: string;
}

export class UpdateTenantDto {
  @ApiPropertyOptional({ example: 'Ferretería El Tornillo Dorado' })
  @Trim()
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @IsNotEmpty({ message: 'El nombre del comercio no puede quedar vacío.' })
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ example: '900123456-7', nullable: true })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(30)
  taxId?: string | null;
}

export class TenantStatusDto {
  @ApiProperty({ enum: ['active', 'suspended'] })
  @IsIn(['active', 'suspended'], {
    message: 'El estado debe ser "active" o "suspended".',
  })
  status!: 'active' | 'suspended';
}

export class CreatePointOfSaleDto {
  @ApiProperty({ example: 'Sede Centro' })
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'El nombre del punto de venta es obligatorio.' })
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional({ example: 'Calle 10 # 5-23' })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  address?: string;
}

export class UpdatePointOfSaleDto {
  @ApiPropertyOptional({ example: 'Sede Centro' })
  @Trim()
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @IsNotEmpty({
    message: 'El nombre del punto de venta no puede quedar vacío.',
  })
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ example: 'Calle 10 # 5-23', nullable: true })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  address?: string | null;

  @ApiPropertyOptional({ example: false, description: 'false lo suspende.' })
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean({ message: 'active debe ser true o false.' })
  active?: boolean;
}
