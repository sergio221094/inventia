import { ArgumentsHost, Catch, ConflictException } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';

const UNIQUE_VIOLATION = '23505';

const MESSAGES: Record<string, string> = {
  users_username_uq: 'El nombre de usuario ya está en uso.',
  points_of_sale_tenant_name_uq:
    'Ese comercio ya tiene un punto de venta con ese nombre.',
  user_points_of_sale_user_id_point_of_sale_id_pk:
    'El usuario ya está asignado a ese punto de venta.',
};

interface PostgresError {
  code?: string;
  constraint?: string;
}

/** Traduce las violaciones de unicidad de PostgreSQL a un 409 legible. */
@Catch()
export class DatabaseExceptionFilter extends BaseExceptionFilter {
  override catch(exception: unknown, host: ArgumentsHost) {
    // Drizzle envuelve el error de `pg` en `cause`.
    const error = (exception as { cause?: PostgresError } | null)?.cause;
    if (error?.code === UNIQUE_VIOLATION) {
      return super.catch(
        new ConflictException(
          MESSAGES[error.constraint ?? ''] ?? 'El registro ya existe.',
        ),
        host,
      );
    }
    return super.catch(exception, host);
  }
}
