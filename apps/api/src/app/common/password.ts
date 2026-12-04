import { applyDecorators } from '@nestjs/common';
import { IsString, Length, Matches } from 'class-validator';

/** Criterios mínimos de una contraseña nueva. El ingreso no los exige. */
export const NewPassword = () =>
  applyDecorators(
    IsString({ message: 'La contraseña es obligatoria.' }),
    Length(8, 128, {
      message: 'La contraseña debe tener entre 8 y 128 caracteres.',
    }),
    Matches(/\p{Lu}/u, {
      message: 'La contraseña debe tener al menos una mayúscula.',
    }),
    Matches(/\d/, { message: 'La contraseña debe tener al menos un número.' }),
  );
