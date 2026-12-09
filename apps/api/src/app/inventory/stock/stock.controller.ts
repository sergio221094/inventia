import { Body, Controller, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Actor } from '../../access/actor';
import { Allow, CurrentActor } from '../../auth/decorators';
import { CreateBatchReceiptDto, CreateReceiptDto } from './stock.dto';
import { StockService } from './stock.service';

const ADMINS = ['platform_admin', 'tenant_admin'] as const;
const NO_SELLERS = 'Un vendedor no puede ingresar existencias.';

@ApiTags('Ingreso de existencias')
@ApiBearerAuth()
@Controller('stock/receipts')
export class StockController {
  constructor(private readonly stock: StockService) {}

  @Post()
  @Allow(NO_SELLERS, ...ADMINS)
  @ApiOperation({
    summary: 'Ingresar existencias de un producto',
    description:
      'El producto se identifica por productId, sku o barcode. Crea un lote nuevo o suma a uno existente (lotId o lotCode) y registra el movimiento de entrada. ' +
      'Mismo código de lote con otro costo o vencimiento → 409; sin código, otra tanda abre un lote nuevo.',
  })
  receive(@CurrentActor() actor: Actor, @Body() body: CreateReceiptDto) {
    return this.stock.receive(actor, body);
  }

  @Post('batch')
  @Allow(NO_SELLERS, ...ADMINS)
  @ApiOperation({
    summary: 'Ingresar existencias de varios productos en una sola operación',
    description:
      'Pensado para el lector de códigos de barras. Todo o nada: si un ítem falla, la respuesta indica cuál ("Ítem 3: …") y no se guarda ninguno.',
  })
  receiveBatch(
    @CurrentActor() actor: Actor,
    @Body() body: CreateBatchReceiptDto,
  ) {
    return this.stock.receiveBatch(actor, body);
  }
}
