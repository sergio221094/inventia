import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  changeProductPrice,
  createProduct,
  findProduct,
  getProductStock,
  InventoryError,
  listLots,
  listPriceHistory,
  listProductUnits,
  listProducts,
  products,
  setProductActive,
  setProductImagePath,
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
import { deleteQuietly, MediaStorage } from '../../media/media-storage';
import {
  imageProblem,
  inspectImage,
  newImageKey,
  thumbKey,
  withImage,
} from './product-image';
import type {
  ChangePriceDto,
  CreateProductDto,
  ListProductsQuery,
  LookupProductQuery,
  ProductUnitsQuery,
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
  return { ...withImage(product), stock, lots };
}

@Injectable()
export class ProductsService {
  constructor(
    @InjectDatabase() private readonly database: Database,
    private readonly media: MediaStorage,
  ) {}

  create(actor: Actor, { tenantId: requested, ...input }: CreateProductDto) {
    const tenantId = scopeTenant(actor, requested);
    return this.database.withContext(dbContext(actor), async (tx) => {
      if (actor.role === 'platform_admin') await findTenant(tx, tenantId);
      return withImage(
        await createProduct(tx, tenantId, { ...input, createdBy: actor.id }),
      );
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
    return { items: items.map(withImage), total, limit, offset };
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
  /** Unidades que ya usa el comercio en sus productos. */
  units(actor: Actor, query: ProductUnitsQuery) {
    const tenantId = scopeTenant(actor, query.tenantId);
    return this.database.withContext(dbContext(actor), (tx) =>
      listProductUnits(tx, tenantId),
    );
  }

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
      return withImage(await updateProduct(tx, tenantId, id, input));
    });
  }

  /** Cambia el valor de venta y lo deja en el historial (misma transacción). */
  changePrice(actor: Actor, id: string, input: ChangePriceDto) {
    return this.database.withContext(dbContext(actor), async (tx) => {
      const tenantId = await tenantOfProduct(tx, actor, id);
      return withImage(
        await changeProductPrice(tx, tenantId, id, {
          salePrice: input.salePrice,
          reason: input.reason,
          changedBy: actor.id,
        }),
      );
    });
  }

  priceHistory(actor: Actor, id: string) {
    return this.database.withContext(dbContext(actor), async (tx) => {
      const tenantId = await tenantOfProduct(tx, actor, id);
      return listPriceHistory(tx, tenantId, id);
    });
  }

  setStatus(actor: Actor, id: string, active: boolean) {
    return this.database.withContext(dbContext(actor), async (tx) => {
      const tenantId = await tenantOfProduct(tx, actor, id);
      return withImage(await setProductActive(tx, tenantId, id, active));
    });
  }

  /**
   * Reemplaza la imagen con las dos variantes que preparó el cliente. Los
   * archivos van al almacenamiento y en la base queda solo su clave. Los
   * anteriores se borran después de confirmar el cambio; si la transacción
   * falla, se borran los recién subidos.
   */
  async setImage(
    actor: Actor,
    id: string,
    files: { full?: Buffer; thumb?: Buffer },
  ) {
    const problem =
      imageProblem('full', files.full) ?? imageProblem('thumb', files.thumb);
    if (problem) throw new BadRequestException(problem);
    const full = files.full as Buffer;
    const thumb = files.thumb as Buffer;
    const type = inspectImage(full)?.contentType;
    if (!type || inspectImage(thumb)?.contentType !== type) {
      throw new BadRequestException(
        'La imagen y la miniatura deben tener el mismo formato.',
      );
    }

    let uploaded: string[] = [];
    try {
      const { product, previous } = await this.database.withContext(
        dbContext(actor),
        async (tx) => {
          const tenantId = await tenantOfProduct(tx, actor, id);
          const key = newImageKey(tenantId, id, type);
          uploaded = [key, thumbKey(key)];
          await Promise.all([
            this.media.put(key, full, type),
            this.media.put(thumbKey(key), thumb, type),
          ]);
          return setProductImagePath(tx, tenantId, id, key);
        },
      );
      uploaded = [];
      if (previous) {
        await deleteQuietly(this.media, [previous, thumbKey(previous)]);
      }
      return withImage(product);
    } catch (error) {
      if (uploaded.length) await deleteQuietly(this.media, uploaded);
      throw error;
    }
  }

  async removeImage(actor: Actor, id: string) {
    const { product, previous } = await this.database.withContext(
      dbContext(actor),
      async (tx) => {
        const tenantId = await tenantOfProduct(tx, actor, id);
        return setProductImagePath(tx, tenantId, id, null);
      },
    );
    if (previous) {
      await deleteQuietly(this.media, [previous, thumbKey(previous)]);
    }
    return withImage(product);
  }
}
