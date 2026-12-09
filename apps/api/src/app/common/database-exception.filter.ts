import {
  ArgumentsHost,
  BadRequestException,
  Catch,
  ConflictException,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { InventoryError, type InventoryErrorCode } from '@org/db';

const UNIQUE_VIOLATION = '23505';

const MESSAGES: Record<string, string> = {
  users_username_uq: 'El nombre de usuario ya está en uso.',
  points_of_sale_tenant_name_uq:
    'Ese comercio ya tiene un punto de venta con ese nombre.',
  user_points_of_sale_user_id_point_of_sale_id_pk:
    'El usuario ya está asignado a ese punto de venta.',
};

const NOT_FOUND: InventoryErrorCode[] = [
  'PRODUCT_NOT_FOUND',
  'LOT_NOT_FOUND',
  'POINT_OF_SALE_NOT_FOUND',
];
// Datos mal formados o que incumplen la configuración del producto.
const BAD_REQUEST: InventoryErrorCode[] = [
  'INVALID_INPUT',
  'LOT_CODE_REQUIRED',
  'EXPIRATION_REQUIRED',
  'LOT_EXPIRED',
  'POINT_OF_SALE_REQUIRED',
  'UNITS_EXCEED_QUANTITY',
];

/** Regla de inventario → respuesta HTTP: 404, 400 o, si choca con el estado actual, 409. */
function fromInventoryError(error: InventoryError): HttpException {
  if (NOT_FOUND.includes(error.code))
    return new NotFoundException(error.message);
  if (BAD_REQUEST.includes(error.code)) {
    return new BadRequestException(error.message);
  }
  return new ConflictException(error.message);
}

interface PostgresError {
  code?: string;
  constraint?: string;
}

/** Traduce las violaciones de unicidad de PostgreSQL a un 409 legible. */
@Catch()
export class DatabaseExceptionFilter extends BaseExceptionFilter {
  override catch(exception: unknown, host: ArgumentsHost) {
    if (exception instanceof InventoryError) {
      return super.catch(fromInventoryError(exception), host);
    }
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
