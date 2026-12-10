export type InventoryErrorCode =
  | 'INVALID_INPUT'
  | 'PRODUCT_NOT_FOUND'
  | 'PRODUCT_INACTIVE'
  | 'PRODUCT_HAS_STOCK'
  | 'DUPLICATE_SKU'
  | 'DUPLICATE_BARCODE'
  | 'PRICE_UNCHANGED'
  | 'NO_PROFIT_MARGIN'
  | 'NO_SALE_PRICE'
  | 'LOT_NOT_FOUND'
  | 'LOT_CODE_REQUIRED'
  | 'LOT_CONFLICT'
  | 'LOT_BLOCKED'
  | 'LOT_DEPLETED'
  | 'LOT_EXPIRED'
  | 'EXPIRATION_REQUIRED'
  | 'INSUFFICIENT_STOCK'
  | 'DUPLICATE_UNIT_BARCODE'
  | 'UNITS_EXCEED_QUANTITY'
  | 'POINT_OF_SALE_REQUIRED'
  | 'POINT_OF_SALE_NOT_FOUND'
  | 'POINT_OF_SALE_INACTIVE';

/** Error de regla de negocio del inventario; `code` es estable para la API y las pruebas. */
export class InventoryError extends Error {
  constructor(
    readonly code: InventoryErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'InventoryError';
  }
}
