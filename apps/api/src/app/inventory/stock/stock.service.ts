import { Injectable } from '@nestjs/common';
import {
  findProduct,
  InventoryError,
  lockProducts,
  receiveStock,
  type Database,
  type Product,
  type Tx,
} from '@org/db';
import { dbContext, type Actor } from '../../access/actor';
import { scopeTenant } from '../../common/tenant-scope';
import { InjectDatabase } from '../../database/database.module';
import { findTenant } from '../../tenants/tenants.service';
import type {
  CreateBatchReceiptDto,
  CreateReceiptDto,
  ReceiptItemDto,
} from './stock.dto';

const summary = ({ id, sku, name, barcode }: Product) => ({
  id,
  sku,
  name,
  barcode,
});

/**
 * Aplica los ítems en orden dentro de la transacción recibida. Primero resuelve
 * todos los productos y los bloquea en orden de id (evita interbloqueos entre
 * lotes simultáneos); después recibe cada ítem. Cualquier error sale como
 * excepción y la transacción completa se revierte.
 */
async function receiveItems(
  tx: Tx,
  actor: Actor,
  tenantId: string,
  pointOfSaleId: string,
  items: ReceiptItemDto[],
  defaults: { reference?: string },
  labelItems: boolean,
) {
  const label = (index: number) => (labelItems ? `Ítem ${index + 1}: ` : '');
  const withContext = async <T>(index: number, work: () => Promise<T>) => {
    try {
      return await work();
    } catch (error) {
      if (error instanceof InventoryError) {
        throw new InventoryError(error.code, label(index) + error.message);
      }
      throw error;
    }
  };

  const productsByItem: Product[] = [];
  for (const [index, item] of items.entries()) {
    productsByItem.push(
      await withContext(index, () =>
        findProduct(tx, tenantId, {
          productId: item.productId,
          sku: item.sku,
          barcode: item.barcode,
        }),
      ),
    );
  }
  await lockProducts(tx, tenantId, [
    ...new Set(productsByItem.map((product) => product.id)),
  ]);

  const results = [];
  for (const [index, item] of items.entries()) {
    const product = productsByItem[index];
    const { lot, movement, lotCreated, units } = await withContext(index, () =>
      receiveStock(tx, tenantId, {
        productId: product.id,
        pointOfSaleId,
        quantity: item.quantity,
        unitCost: item.unitCost,
        lotCost: item.lotCost,
        additionalCosts: item.additionalCosts,
        lotId: item.lotId,
        lotCode: item.lotCode,
        expiresAt: item.expirationDate,
        manufacturedAt: item.manufacturedDate,
        attributes: item.extraAttributes,
        reference: item.reference ?? defaults.reference,
        entryDate: item.entryDate,
        unitBarcodes: item.unitBarcodes?.map((code) => code.trim()),
        createdBy: actor.id,
      }),
    );
    results.push({
      product: summary(product),
      lot,
      movement,
      lotCreated,
      units,
    });
  }
  return results;
}

@Injectable()
export class StockService {
  constructor(@InjectDatabase() private readonly database: Database) {}

  /** Un ingreso: crea el lote o suma a uno existente y registra el movimiento. */
  receive(
    actor: Actor,
    { tenantId: requested, pointOfSaleId, ...item }: CreateReceiptDto,
  ) {
    const tenantId = scopeTenant(actor, requested);
    return this.database.withContext(dbContext(actor), async (tx) => {
      if (actor.role === 'platform_admin') await findTenant(tx, tenantId);
      const [result] = await receiveItems(
        tx,
        actor,
        tenantId,
        pointOfSaleId,
        [item],
        {},
        false,
      );
      return result;
    });
  }

  /** Varios ingresos (p. ej. una ráfaga del lector): todos o ninguno. */
  receiveBatch(actor: Actor, body: CreateBatchReceiptDto) {
    const tenantId = scopeTenant(actor, body.tenantId);
    return this.database.withContext(dbContext(actor), async (tx) => {
      if (actor.role === 'platform_admin') await findTenant(tx, tenantId);
      const items = await receiveItems(
        tx,
        actor,
        tenantId,
        body.pointOfSaleId,
        body.items,
        { reference: body.reference },
        true,
      );
      return {
        pointOfSaleId: body.pointOfSaleId,
        count: items.length,
        totalQuantity: items.reduce(
          (sum, i) => sum + i.movement.quantityDelta,
          0,
        ),
        lotsCreated: items.filter((i) => i.lotCreated).length,
        unitsCreated: items.reduce((sum, i) => sum + i.units.length, 0),
        items,
      };
    });
  }
}
