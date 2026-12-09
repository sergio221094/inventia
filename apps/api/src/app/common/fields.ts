import { ValidateBy, type ValidationArguments } from 'class-validator';
import { Transform } from 'class-transformer';

export const Trim = () =>
  Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

export const TrimLowercase = () =>
  Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  );

/** Limita el tamaño (en caracteres de JSON) de un objeto libre, p. ej. atributos. */
export const MaxJsonSize = (maxChars: number) =>
  ValidateBy({
    name: 'maxJsonSize',
    constraints: [maxChars],
    validator: {
      validate: (value: unknown) =>
        value === undefined ||
        value === null ||
        JSON.stringify(value).length <= maxChars,
      defaultMessage: ({ property }: ValidationArguments) =>
        `${property} es demasiado grande (máximo ${maxChars} caracteres).`,
    },
  });
