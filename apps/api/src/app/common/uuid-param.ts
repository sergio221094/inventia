import { BadRequestException, Param, ParseUUIDPipe } from '@nestjs/common';

export const UuidParam = (name: string) =>
  Param(
    name,
    new ParseUUIDPipe({
      exceptionFactory: () =>
        new BadRequestException(`El parámetro "${name}" debe ser un UUID.`),
    }),
  );
