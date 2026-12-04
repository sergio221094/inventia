import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, Matches, MaxLength } from 'class-validator';
import { TrimLowercase } from '../common/fields';

export class LoginDto {
  @ApiProperty({ example: 'admin' })
  @TrimLowercase()
  @IsString()
  @IsNotEmpty({ message: 'El usuario es obligatorio.' })
  @MaxLength(50)
  username!: string;

  @ApiProperty({ example: 'una-clave-segura' })
  @IsString()
  @IsNotEmpty({ message: 'La contraseña es obligatoria.' })
  @MaxLength(128)
  password!: string;
}

export class PinLoginDto {
  @ApiProperty({ description: 'Token entregado al registrar el dispositivo.' })
  @IsString()
  @IsNotEmpty({ message: 'El token del dispositivo es obligatorio.' })
  @MaxLength(100)
  deviceToken!: string;

  @ApiProperty({ example: 'vendedor1' })
  @TrimLowercase()
  @IsString()
  @IsNotEmpty({ message: 'El usuario es obligatorio.' })
  @MaxLength(50)
  username!: string;

  @ApiProperty({ example: '4821' })
  @Matches(/^\d{4,6}$/, { message: 'El PIN debe tener entre 4 y 6 dígitos.' })
  pin!: string;
}

export class RefreshDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty({ message: 'El token de renovación es obligatorio.' })
  @MaxLength(100)
  refreshToken!: string;
}

const DEVICE_PIN = /^\d{4}$/;
const DEVICE_PIN_MESSAGE = 'El PIN debe tener 4 dígitos.';

export class DeviceTokenDto {
  @ApiProperty({ description: 'Token entregado al activar el PIN.' })
  @IsString()
  @IsNotEmpty({ message: 'El token del dispositivo es obligatorio.' })
  @MaxLength(100)
  deviceToken!: string;
}

export class DevicePinLoginDto extends DeviceTokenDto {
  @ApiProperty({ example: '4821' })
  @Matches(DEVICE_PIN, { message: DEVICE_PIN_MESSAGE })
  pin!: string;
}

export class DevicePinSetupDto {
  @ApiProperty({ description: 'Contraseña actual, para confirmar.' })
  @IsString()
  @IsNotEmpty({ message: 'La contraseña es obligatoria.' })
  @MaxLength(128)
  password!: string;

  @ApiProperty({ example: '4821' })
  @Matches(DEVICE_PIN, { message: DEVICE_PIN_MESSAGE })
  pin!: string;
}
