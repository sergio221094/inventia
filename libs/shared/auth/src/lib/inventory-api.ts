import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { API_URL, ApiService } from './api.service';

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
  createdAt: string;
  updatedAt: string;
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
  unitCost?: number;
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
  movement: { id: string; quantityDelta: number; entryDate: string };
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

  products(filters: ProductQuery = {}) {
    return this.api.get<ProductPage>(`/products${query(filters)}`);
  }

  /** La API deduce el comercio del propio producto: aquí no se envía `tenantId`. */
  product(id: string, pointOfSaleId?: string) {
    return this.api.get<ProductDetail>(
      `/products/${id}${query({ pointOfSaleId, includeDepleted: true })}`,
    );
  }

  /** Producto por lo que leyó el lector: código de barras o SKU. */
  lookup(code: string, tenantId?: string, pointOfSaleId?: string) {
    return this.api.get<ProductDetail>(
      `/products/lookup${query({ code, tenantId, pointOfSaleId })}`,
    );
  }

  createProduct(product: NewProduct) {
    return this.api.post<Product>('/products', product);
  }

  updateProduct(id: string, changes: ProductChanges) {
    return this.api.patch<Product>(`/products/${id}`, changes);
  }

  setProductActive(id: string, active: boolean) {
    return this.api.patch<Product>(`/products/${id}/status`, { active });
  }

  receive(receipt: Receipt) {
    return this.api.post<ReceiptResult>('/stock/receipts', receipt);
  }

  receiveBatch(receipt: BatchReceipt) {
    return this.api.post<BatchReceiptResult>('/stock/receipts/batch', receipt);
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
    return this.api.post<ImportReport>('/stock/imports', form(file, options));
  }
}

function form(file: File, options: ImportOptions): FormData {
  const data = new FormData();
  data.append('file', file);
  for (const [key, value] of Object.entries(options)) {
    if (value !== undefined && value !== '') data.append(key, String(value));
  }
  return data;
}
