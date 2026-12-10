import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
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
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { ROLES, type Role } from '../access/actor';
import { Trim, TrimLowercase } from '../common/fields';
import { NewPassword } from '../common/password';

/** 7 a 15 dígitos con «+» opcional, después de quitar espacios, guiones, puntos y paréntesis. */
const PHONE = /^\+?\d{7,15}$/;
const PHONE_MESSAGE =
  'El teléfono debe tener de 7 a 15 dígitos (puede empezar con +).';
const NormalizePhone = () =>
  Transform(({ value }) =>
    typeof value === 'string' ? value.replace(/[\s().-]/g, '') : value,
  );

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

  @ApiProperty({
    example: '300 123 4567',
    description:
      'Teléfono de contacto. Se guardan solo los dígitos (y el + inicial).',
  })
  @NormalizePhone()
  @IsString({ message: 'El teléfono es obligatorio.' })
  @Matches(PHONE, { message: PHONE_MESSAGE })
  phone!: string;

  @ApiProperty({
    example: 'Clave-segura-1',
    description: 'Mínimo 8 caracteres, con una mayúscula y un número.',
  })
  @NewPassword()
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

/** Omitir un campo lo deja igual; enviarlo en null se rechaza. */
const Optional = () => ValidateIf((_, value) => value !== undefined);

export class UpdateUserDto {
  @ApiPropertyOptional({ example: 'vendedor1' })
  @TrimLowercase()
  @Optional()
  @Matches(/^[a-z0-9._-]{3,50}$/, {
    message:
      'El usuario debe tener de 3 a 50 caracteres: letras sin tilde, números, punto, guion o guion bajo.',
  })
  username?: string;

  @ApiPropertyOptional({ example: 'Ana Pérez' })
  @Trim()
  @Optional()
  @IsString()
  @IsNotEmpty({ message: 'El nombre completo es obligatorio.' })
  @MaxLength(120)
  fullName?: string;

  @ApiPropertyOptional({
    example: '+57 300 123 4567',
    description: 'Cambia el teléfono; no se puede borrar.',
  })
  @NormalizePhone()
  @Optional()
  @IsString({ message: 'El teléfono es obligatorio.' })
  @Matches(PHONE, { message: PHONE_MESSAGE })
  phone?: string;

  @ApiPropertyOptional({ example: true })
  @Optional()
  @IsBoolean({ message: 'active debe ser true o false.' })
  active?: boolean;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Solo el administrador global, para un administrador de comercio.',
  })
  @Optional()
  @IsUUID(undefined, { message: 'tenantId debe ser un UUID.' })
  tenantId?: string;

  @ApiPropertyOptional({
    type: [String],
    format: 'uuid',
    description: 'Solo vendedores: reemplaza sus puntos de venta.',
  })
  @Optional()
  @IsArray()
  @ArrayMaxSize(50)
  @ArrayUnique({ message: 'Hay puntos de venta repetidos.' })
  @IsUUID(undefined, {
    each: true,
    message: 'Cada punto de venta debe ser un UUID.',
  })
  pointOfSaleIds?: string[];
}

export class PasswordDto {
  @ApiProperty({ example: 'Clave-segura-1' })
  @NewPassword()
  password!: string;
}
