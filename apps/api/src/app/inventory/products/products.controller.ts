import { Body, Controller, Get, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Actor } from '../../access/actor';
import { Allow, CurrentActor } from '../../auth/decorators';
import { UuidParam } from '../../common/uuid-param';
import {
  CreateProductDto,
  ListProductsQuery,
  LookupProductQuery,
  ProductDetailQuery,
  ProductStatusDto,
  UpdateProductDto,
} from './products.dto';
import { ProductsService } from './products.service';

const ADMINS = ['platform_admin', 'tenant_admin'] as const;
const NO_SELLERS = 'Un vendedor no puede modificar el catálogo de productos.';

@ApiTags('Productos')
@ApiBearerAuth()
@Controller('products')
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Post()
  @Allow(NO_SELLERS, ...ADMINS)
  @ApiOperation({ summary: 'Crear un producto' })
  create(@CurrentActor() actor: Actor, @Body() body: CreateProductDto) {
    return this.products.create(actor, body);
  }

  @Get()
  @ApiOperation({
    summary: 'Listar productos con búsqueda por nombre, SKU o código de barras',
    description:
      'Devuelve `items` (cada uno con `onHand`, el stock activo), `total`, `limit` y `offset`.',
  })
  list(@CurrentActor() actor: Actor, @Query() query: ListProductsQuery) {
    return this.products.list(actor, query);
  }

  // Debe ir antes de ':productId' para que "lookup" no se lea como un id.
  @Get('lookup')
  @ApiOperation({
    summary: 'Resolver un producto escaneado (código de barras o SKU)',
    description:
      'Con `code` se busca primero como código de barras y luego como SKU. Devuelve el detalle completo.',
  })
  lookup(@CurrentActor() actor: Actor, @Query() query: LookupProductQuery) {
    return this.products.lookup(actor, query);
  }

  @Get(':productId')
  @ApiOperation({ summary: 'Detalle de un producto con su stock y sus lotes' })
  get(
    @CurrentActor() actor: Actor,
    @UuidParam('productId') id: string,
    @Query() query: ProductDetailQuery,
  ) {
    return this.products.get(
      actor,
      id,
      query.includeDepleted,
      query.pointOfSaleId,
    );
  }

  @Patch(':productId')
  @Allow(NO_SELLERS, ...ADMINS)
  @ApiOperation({ summary: 'Modificar los datos de un producto' })
  update(
    @CurrentActor() actor: Actor,
    @UuidParam('productId') id: string,
    @Body() body: UpdateProductDto,
  ) {
    return this.products.update(actor, id, body);
  }

  @Patch(':productId/status')
  @Allow(NO_SELLERS, ...ADMINS)
  @ApiOperation({
    summary: 'Activar o desactivar un producto',
    description: 'Un producto con existencias no se puede desactivar.',
  })
  setStatus(
    @CurrentActor() actor: Actor,
    @UuidParam('productId') id: string,
    @Body() body: ProductStatusDto,
  ) {
    return this.products.setStatus(actor, id, body.active);
  }
}
