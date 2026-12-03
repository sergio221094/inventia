import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  MaxLength,
} from 'class-validator';
import { ROLES, type Role } from '../access/actor';
import { Trim, TrimLowercase } from '../common/fields';

const PIN = /^\d{4,6}$/;
const PIN_MESSAGE = 'El PIN debe tener entre 4 y 6 dígitos.';

export class CreateUserDto {
  @ApiProperty({
    enum: ROLES,
    description: 'platform_admin siempre se rechaza.',
  })
  @IsIn(ROLES, { message: `El rol debe ser uno de: ${ROLES.join(', ')}.` })
  role!: Role;

  @ApiProperty({ example: 'vendedor1' })
  @TrimLowercase()
  @Matches(/^[a-z0-9._-]{3,50}$/, {
    message:
      'El usuario debe tener de 3 a 50 caracteres: letras sin tilde, números, punto, guion o guion bajo.',
  })
  username!: string;

  @ApiProperty({ example: 'Ana Pérez' })
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'El nombre completo es obligatorio.' })
  @MaxLength(120)
  fullName!: string;

  @ApiProperty({ example: 'clave-de-8-o-mas' })
  @IsString()
  @Length(8, 128, {
    message: 'La contraseña debe tener entre 8 y 128 caracteres.',
  })
  password!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Obligatorio para el administrador global. El administrador de comercio puede omitirlo.',
  })
  @IsOptional()
  @IsUUID(undefined, { message: 'tenantId debe ser un UUID.' })
  tenantId?: string;

  @ApiPropertyOptional({
    example: '4821',
    description: 'Solo vendedores; lo asigna el administrador de comercio.',
  })
  @IsOptional()
  @Matches(PIN, { message: PIN_MESSAGE })
  pin?: string;

  @ApiPropertyOptional({
    type: [String],
    format: 'uuid',
    description: 'Solo vendedores: puntos de venta de su comercio.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ArrayUnique({ message: 'Hay puntos de venta repetidos.' })
  @IsUUID(undefined, {
    each: true,
    message: 'Cada punto de venta debe ser un UUID.',
  })
  pointOfSaleIds?: string[];
}

export class ListUsersQuery {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID(undefined, { message: 'tenantId debe ser un UUID.' })
  tenantId?: string;

  @ApiPropertyOptional({ enum: ROLES })
  @IsOptional()
  @IsIn(ROLES, { message: `El rol debe ser uno de: ${ROLES.join(', ')}.` })
  role?: Role;
}

export class UserStatusDto {
  @ApiProperty({ example: false })
  @IsBoolean({ message: 'active debe ser true o false.' })
  active!: boolean;
}

export class PinDto {
  @ApiProperty({ example: '4821' })
  @Matches(PIN, { message: PIN_MESSAGE })
  pin!: string;
}

export class AssignTenantDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID(undefined, { message: 'tenantId debe ser un UUID.' })
  tenantId!: string;
}

export class AssignPointOfSaleDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID(undefined, { message: 'pointOfSaleId debe ser un UUID.' })
  pointOfSaleId!: string;
}
