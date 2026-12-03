import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { Trim } from '../common/fields';

export class RegisterDeviceDto {
  @ApiProperty({ example: 'Celular de la caja 1' })
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'El nombre del dispositivo es obligatorio.' })
  @MaxLength(80)
  name!: string;
}
