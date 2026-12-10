import { Injectable } from '@angular/core';

export type ProductSort = 'name' | 'sku' | 'stock';

/** Filtros del listado de productos. */
export interface ProductListFilters {
  tenantId: string;
  pointOfSaleId: string;
  search: string;
  sort: ProductSort;
}

/**
 * Últimos filtros del listado, mientras dure la sesión en la pestaña. Así, al
 * ir a «Ver lotes» o «Modificar» y volver (con el enlace o con el botón atrás
 * del navegador), el listado sigue en el mismo comercio, sede y búsqueda.
 */
@Injectable({ providedIn: 'root' })
export class ProductListState {
  last: ProductListFilters | null = null;
}
