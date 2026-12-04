import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsInt, Max, Min } from 'class-validator';

const MINUTES = 'Los minutos deben ser un número entero entre 1 y 120.';

export class SessionSettingsDto {
  @ApiProperty({ example: true })
  @IsBoolean({ message: 'Indica si el cierre por inactividad está activo.' })
  idleLogout!: boolean;

  @ApiProperty({ example: 3, minimum: 1, maximum: 120 })
  @IsInt({ message: MINUTES })
  @Min(1, { message: MINUTES })
  @Max(120, { message: MINUTES })
  idleMinutes!: number;
}
