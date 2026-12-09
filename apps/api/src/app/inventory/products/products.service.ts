import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  createProduct,
  findProduct,
  getProductStock,
  InventoryError,
  listLots,
  listProducts,
  products,
  setProductActive,
  updateProduct,
  type Database,
  type Product,
  type Tx,
} from '@org/db';
import { eq } from 'drizzle-orm';
import { dbContext, type Actor } from '../../access/actor';
import { scopeTenant } from '../../common/tenant-scope';
import { InjectDatabase } from '../../database/database.module';
import { findTenant } from '../../tenants/tenants.service';
import type {
  CreateProductDto,
  ListProductsQuery,
  LookupProductQuery,
  UpdateProductDto,
} from './products.dto';

/** Comercio dueño del producto. Con RLS, uno ajeno simplemente no existe. */
async function tenantOfProduct(tx: Tx, actor: Actor, productId: string) {
  if (actor.tenantId) return actor.tenantId;
  const [row] = await tx
    .select({ tenantId: products.tenantId })
    .from(products)
    .where(eq(products.id, productId));
  if (!row) throw new NotFoundException('Producto no encontrado.');
  return row.tenantId;
}

/** Producto + stock agregado + lotes (por defecto sin los agotados). */
async function toDetail(
  tx: Tx,
  product: Product,
  includeDepleted = false,
  pointOfSaleId?: string,
) {
  // El stock y los lotes son de la sede indicada; sin ella, de todas las del comercio.
  const [stock, lots] = await Promise.all([
    getProductStock(tx, product.tenantId, product.id, undefined, pointOfSaleId),
    listLots(tx, product.tenantId, product.id, {
      includeDepleted,
      pointOfSaleId,
    }),
  ]);
  return { ...product, stock, lots };
}

@Injectable()
export class ProductsService {
  constructor(@InjectDatabase() private readonly database: Database) {}

  create(actor: Actor, { tenantId: requested, ...input }: CreateProductDto) {
    const tenantId = scopeTenant(actor, requested);
    return this.database.withContext(dbContext(actor), async (tx) => {
      if (actor.role === 'platform_admin') await findTenant(tx, tenantId);
      return createProduct(tx, tenantId, input);
    });
  }

  async list(actor: Actor, query: ListProductsQuery) {
    const tenantId = scopeTenant(actor, query.tenantId);
    const limit = query.limit ?? 50;
    const offset = query.offset ?? 0;
    const { items, total } = await this.database.withContext(
      dbContext(actor),
      (tx) =>
        listProducts(tx, tenantId, {
          search: query.search,
          active: query.active,
          pointOfSaleId: query.pointOfSaleId,
          limit,
          offset,
        }),
    );
    return { items, total, limit, offset };
  }

  get(
    actor: Actor,
    id: string,
    includeDepleted?: boolean,
    pointOfSaleId?: string,
  ) {
    return this.database.withContext(dbContext(actor), async (tx) => {
      const tenantId = await tenantOfProduct(tx, actor, id);
      const product = await findProduct(tx, tenantId, { productId: id });
      return toDetail(tx, product, includeDepleted, pointOfSaleId);
    });
  }

  /** Para el lector: `code` se busca como código de barras y luego como SKU. */
  lookup(actor: Actor, query: LookupProductQuery) {
    const given = [query.code, query.sku, query.barcode].filter(Boolean);
    if (given.length !== 1) {
      throw new BadRequestException(
        'Indica exactamente uno de: code, sku o barcode.',
      );
    }
    const tenantId = scopeTenant(actor, query.tenantId);
    return this.database.withContext(dbContext(actor), async (tx) => {
      let product: Product;
      if (query.code) {
        try {
          product = await findProduct(tx, tenantId, { barcode: query.code });
        } catch (error) {
          if (
            !(error instanceof InventoryError) ||
            error.code !== 'PRODUCT_NOT_FOUND'
          ) {
            throw error;
          }
          product = await findProduct(tx, tenantId, { sku: query.code });
        }
      } else {
        product = await findProduct(tx, tenantId, {
          sku: query.sku,
          barcode: query.barcode,
        });
      }
      return toDetail(tx, product, query.includeDepleted, query.pointOfSaleId);
    });
  }

  update(actor: Actor, id: string, input: UpdateProductDto) {
    return this.database.withContext(dbContext(actor), async (tx) => {
      const tenantId = await tenantOfProduct(tx, actor, id);
      return updateProduct(tx, tenantId, id, input);
    });
  }

  setStatus(actor: Actor, id: string, active: boolean) {
    return this.database.withContext(dbContext(actor), async (tx) => {
      const tenantId = await tenantOfProduct(tx, actor, id);
      return setProductActive(tx, tenantId, id, active);
    });
  }
}
