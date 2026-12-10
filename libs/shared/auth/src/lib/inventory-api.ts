import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { type Observable, tap } from 'rxjs';
import { API_URL, ApiService } from './api.service';
import type { RequestOptions } from './loading';

export type LotStatus = 'active' | 'depleted' | 'blocked';

export interface Product {
  id: string;
  tenantId: string;
  sku: string;
  barcode: string | null;
  name: string;
  description: string | null;
  unit: string;
  tracksLots: boolean;
  tracksExpiration: boolean;
  attributes: Record<string, unknown>;
  active: boolean;
  /** Valor de venta vigente, decimal como texto; nulo en productos previos al campo. */
  salePrice: string | null;
  /** Referencia a la imagen en el almacenamiento de archivos; nula si no tiene. */
  imagePath: string | null;
  /** Direcciones de la imagen; nulo si no tiene. */
  image: ProductImage | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Imagen cuadrada del producto: `url` 512 px, `thumbUrl` 128 px. Relativas a
 * la API mientras ella sirve los archivos (`/media/…`); absolutas cuando vienen
 * de un bucket o CDN.
 */
export interface ProductImage {
  url: string;
  thumbUrl: string;
}

/** Una fila del historial de valores de venta. */
export interface PriceChange {
  id: string;
  salePrice: string;
  /** Valor que reemplazó; nulo en el primero. */
  previousPrice: string | null;
  reason: string | null;
  changedByName: string | null;
  createdAt: string;
}

export interface ProductListItem extends Product {
  onHand: number;
}

export interface ProductPage {
  items: ProductListItem[];
  total: number;
  limit: number;
  offset: number;
}

export interface Lot {
  id: string;
  /** Sede dueña del lote: cada sede tiene su inventario. */
  pointOfSaleId: string;
  lotCode: string;
  initialQuantity: number;
  currentQuantity: number;
  /** Decimal como texto, tal como lo entrega la API. */
  unitCost: string;
  manufacturedAt: string | null;
  expiresAt: string | null;
  status: LotStatus;
  attributes: Record<string, unknown>;
  /** Cuándo se creó el lote (su primer ingreso). */
  createdAt: string;
  /** Fecha de ingreso (aaaa-mm-dd) que se indicó en su primera entrada. */
  entryDate: string | null;
}

export interface StockSummary {
  onHand: number;
  expired: number;
  available: number;
  blocked: number;
  activeLots: number;
}

export interface ProductDetail extends Product {
  stock: StockSummary;
  lots: Lot[];
}

export interface NewProduct {
  sku: string;
  name: string;
  barcode?: string;
  description?: string;
  unit?: string;
  tracksLots?: boolean;
  tracksExpiration?: boolean;
  attributes?: Record<string, unknown>;
  /** Valor de venta inicial (obligatorio). */
  salePrice: number;
  /** Solo el administrador global. */
  tenantId?: string;
}

export interface ProductChanges {
  sku?: string;
  name?: string;
  /** `null` lo borra. */
  barcode?: string | null;
  description?: string | null;
  unit?: string;
  tracksLots?: boolean;
  tracksExpiration?: boolean;
  attributes?: Record<string, unknown>;
}

export interface ProductQuery {
  search?: string;
  active?: boolean;
  limit?: number;
  offset?: number;
  tenantId?: string;
  /** Stock de esa sede; sin ella, el de todas. */
  pointOfSaleId?: string;
}

export interface ReceiptItem {
  productId?: string;
  sku?: string;
  barcode?: string;
  quantity: number;
  /** Costo unitario directo (o `lotCost`, no ambos). */
  unitCost?: number;
  /** Lo pagado por toda la tanda; el costo unitario lo calcula la API. */
  lotCost?: number;
  /** Envío, fletes… (solo con `lotCost`). */
  additionalCosts?: number;
  lotCode?: string;
  expirationDate?: string;
  manufacturedDate?: string;
  extraAttributes?: Record<string, unknown>;
  reference?: string;
  /** AAAA-MM-DD en que entró la mercancía; por defecto hoy, nunca futura. */
  entryDate?: string;
  /** Código de barras de cada unidad física (opcional; no más que `quantity`). */
  unitBarcodes?: string[];
}

export interface LotUnit {
  id: string;
  lotId: string;
  unitBarcode: string;
  status: 'in_stock' | 'sold' | 'damaged';
}

/** Un ingreso: sede que recibe + los datos de la entrada. */
export interface Receipt extends ReceiptItem {
  tenantId?: string;
  /** Sede que recibe la mercancía. */
  pointOfSaleId: string;
}

export interface ReceiptResult {
  product: { id: string; sku: string; name: string; barcode: string | null };
  lot: Lot;
  movement: {
    id: string;
    quantityDelta: number;
    entryDate: string;
    lotCost: string | null;
    additionalCosts: string | null;
  };
  lotCreated: boolean;
  /** Vacío si el ingreso fue solo por cantidad. */
  units: LotUnit[];
}

export interface BatchReceipt {
  tenantId?: string;
  /** Sede que recibe todos los ítems. */
  pointOfSaleId: string;
  reference?: string;
  items: ReceiptItem[];
}

export interface BatchReceiptResult {
  pointOfSaleId: string;
  count: number;
  totalQuantity: number;
  lotsCreated: number;
  items: unknown[];
}

export type ImportMode = 'strict' | 'skip_invalid';

export interface ImportRowError {
  field: string;
  code: string;
  message: string;
}

export interface ImportRow {
  row: number;
  status: 'valid' | 'error';
  action?: 'lot_created' | 'lot_updated';
  lotCode?: string;
  sku?: string;
  barcode?: string;
  product?: { id: string; sku: string; name: string };
  errors: ImportRowError[];
}

export interface ImportSummary {
  totalRows: number;
  validRows: number;
  invalidRows: number;
  totalQuantity: number;
  lotsCreated: number;
  lotsUpdated: number;
  productsAffected: number;
}

export interface ImportReport {
  pointOfSaleId: string;
  dryRun: boolean;
  committed: boolean;
  /** SHA-256 del archivo; se reenvía al importar. */
  fileHash: string;
  alreadyImported: { importId: string; importedAt: string } | null;
  ignoredColumns: string[];
  summary: ImportSummary;
  rows: ImportRow[];
  importId?: string;
}

export interface ImportOptions {
  /** Sede que recibe todas las filas del archivo. */
  pointOfSaleId: string;
  mode?: ImportMode;
  reference?: string;
  expectedFileHash?: string;
  allowDuplicate?: boolean;
  tenantId?: string;
}

function params(values: object): HttpParams {
  let result = new HttpParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== null && value !== '') {
      result = result.set(key, String(value));
    }
  }
  return result;
}

const query = (values: object) => {
  const text = params(values).toString();
  return text ? `?${text}` : '';
};

/** Catálogo, ingreso de existencias e importación por archivo. */
@Injectable({ providedIn: 'root' })
export class InventoryApi {
  private readonly api = inject(ApiService);
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(API_URL);
  private readonly version = signal(0);

  /**
   * Sube con cada cambio confirmado del catálogo o de las existencias. Las
   * pantallas que se conservan en memoria (el listado) lo comparan para saber
   * si deben volver a consultar.
   */
  readonly changes = this.version.asReadonly();

  private changed<T>(request: Observable<T>): Observable<T> {
    return request.pipe(tap(() => this.version.update((v) => v + 1)));
  }

  /** `silent`: sin pantalla de carga (búsqueda mientras se escribe). */
  products(filters: ProductQuery = {}, options?: RequestOptions) {
    return this.api.get<ProductPage>(`/products${query(filters)}`, options);
  }

  /** La API deduce el comercio del propio producto: aquí no se envía `tenantId`. */
  product(id: string, pointOfSaleId?: string) {
    return this.api.get<ProductDetail>(
      `/products/${id}${query({ pointOfSaleId, includeDepleted: true })}`,
    );
  }

  /** Unidades de medida que ya usan los productos del comercio. */
  units(tenantId?: string) {
    return this.api.get<string[]>(`/products/units${query({ tenantId })}`);
  }

  /** Producto por lo que leyó el lector: código de barras o SKU. */
  lookup(code: string, tenantId?: string, pointOfSaleId?: string) {
    return this.api.get<ProductDetail>(
      `/products/lookup${query({ code, tenantId, pointOfSaleId })}`,
    );
  }

  createProduct(product: NewProduct) {
    return this.changed(this.api.post<Product>('/products', product));
  }

  updateProduct(id: string, changes: ProductChanges) {
    return this.changed(this.api.patch<Product>(`/products/${id}`, changes));
  }

  /** Único camino para cambiar el valor de venta; deja historial. */
  changePrice(id: string, salePrice: number, reason?: string) {
    return this.changed(
      this.api.put<Product>(`/products/${id}/price`, {
        salePrice,
        ...(reason ? { reason } : {}),
      }),
    );
  }

  /** Valores que ha tenido el producto, del más reciente al más antiguo. */
  priceHistory(id: string) {
    return this.api.get<PriceChange[]>(`/products/${id}/prices`);
  }

  /**
   * Reemplaza la imagen. Ambos archivos ya vienen cuadrados y comprimidos
   * (WebP o JPEG): `full` de 512 px y `thumb` de 128 px.
   */
  uploadImage(id: string, full: Blob, thumb: Blob) {
    const data = new FormData();
    data.append('image', full, `image.${extension(full)}`);
    data.append('thumb', thumb, `thumb.${extension(thumb)}`);
    return this.changed(this.api.put<Product>(`/products/${id}/image`, data));
  }

  removeImage(id: string) {
    return this.changed(this.api.delete<Product>(`/products/${id}/image`));
  }

  /** Dirección para un `<img>`: las relativas se resuelven contra la API. */
  imageSrc(url: string): string {
    return /^https?:\/\//i.test(url) ? url : `${this.baseUrl}${url}`;
  }

  setProductActive(id: string, active: boolean) {
    return this.changed(this.api.patch<Product>(`/products/${id}/status`, { active }));
  }

  receive(receipt: Receipt) {
    return this.changed(this.api.post<ReceiptResult>('/stock/receipts', receipt));
  }

  receiveBatch(receipt: BatchReceipt) {
    return this.changed(this.api.post<BatchReceiptResult>('/stock/receipts/batch', receipt));
  }

  /** Plantilla de importación como archivo. */
  template(format: 'xlsx' | 'csv', examples: boolean) {
    return this.http.get(
      `${this.baseUrl}/stock/imports/template${query({ format, examples })}`,
      { responseType: 'blob' },
    );
  }

  previewImport(file: File, options: ImportOptions) {
    return this.api.post<ImportReport>(
      '/stock/imports/preview',
      form(file, options),
    );
  }

  import(file: File, options: ImportOptions) {
    return this.changed(this.api.post<ImportReport>('/stock/imports', form(file, options)));
  }
}

const extension = (blob: Blob) => (blob.type === 'image/jpeg' ? 'jpg' : 'webp');

function form(file: File, options: ImportOptions): FormData {
  const data = new FormData();
  data.append('file', file);
  for (const [key, value] of Object.entries(options)) {
    if (value !== undefined && value !== '') data.append(key, String(value));
  }
  return data;
}
