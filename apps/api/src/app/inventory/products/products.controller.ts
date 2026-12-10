import {
  Body,
  Controller,
  Delete,
  Get,
  Patch,
  Post,
  Put,
  Query,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Actor } from '../../access/actor';
import { Allow, CurrentActor } from '../../auth/decorators';
import { UuidParam } from '../../common/uuid-param';
import {
  ChangePriceDto,
  CreateProductDto,
  ListProductsQuery,
  LookupProductQuery,
  ProductUnitsQuery,
  ProductDetailQuery,
  ProductStatusDto,
  UpdateProductDto,
} from './products.dto';
import { IMAGE_MAX_BYTES } from './product-image';
import { ProductsService } from './products.service';

type ImageUploads = {
  image?: { buffer: Buffer }[];
  thumb?: { buffer: Buffer }[];
};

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

  // Debe ir antes de ':productId' para que "units" no se lea como un id.
  @Get('units')
  @ApiOperation({
    summary: 'Unidades de medida que ya usa el comercio',
    description:
      'Valores distintos de `unit` en los productos del comercio, en orden alfabético. La web los suma a las unidades comunes.',
  })
  units(@CurrentActor() actor: Actor, @Query() query: ProductUnitsQuery) {
    return this.products.units(actor, query);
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

  @Put(':productId/price')
  @Allow(NO_SELLERS, ...ADMINS)
  @ApiOperation({
    summary: 'Cambiar el valor de venta',
    description:
      'Actualiza el valor vigente y agrega una fila al historial con el valor anterior, quién y cuándo. 409 si es igual al actual.',
  })
  changePrice(
    @CurrentActor() actor: Actor,
    @UuidParam('productId') id: string,
    @Body() body: ChangePriceDto,
  ) {
    return this.products.changePrice(actor, id, body);
  }

  @Get(':productId/prices')
  @ApiOperation({
    summary: 'Historial de valores de venta',
    description:
      'Del más reciente al más antiguo; cada fila trae el valor, el anterior, el motivo, quién y cuándo.',
  })
  priceHistory(
    @CurrentActor() actor: Actor,
    @UuidParam('productId') id: string,
  ) {
    return this.products.priceHistory(actor, id);
  }

  @Put(':productId/image')
  @Allow(NO_SELLERS, ...ADMINS)
  @UseInterceptors(
    FileFieldsInterceptor(
      [
        { name: 'image', maxCount: 1 },
        { name: 'thumb', maxCount: 1 },
      ],
      // Multer corta antes de leer de más (413); la validación fina va después.
      { limits: { fileSize: IMAGE_MAX_BYTES.full, files: 2, fields: 0 } },
    ),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['image', 'thumb'],
      properties: {
        image: {
          type: 'string',
          format: 'binary',
          description: 'WebP o JPEG de 512×512, máximo 120 KB.',
        },
        thumb: {
          type: 'string',
          format: 'binary',
          description: 'WebP o JPEG de 128×128, máximo 24 KB.',
        },
      },
    },
  })
  @ApiOperation({
    summary: 'Cargar o reemplazar la imagen del producto',
    description:
      'El cliente recorta (cuadrada), redimensiona y comprime; la API verifica formato, dimensiones y peso leyendo el archivo. Los archivos van al almacenamiento de archivos y en el producto queda solo su referencia (`imagePath`). Devuelve el producto con `image.url` y `image.thumbUrl`.',
  })
  setImage(
    @CurrentActor() actor: Actor,
    @UuidParam('productId') id: string,
    @UploadedFiles() files: ImageUploads | undefined,
  ) {
    return this.products.setImage(actor, id, {
      full: files?.image?.[0]?.buffer,
      thumb: files?.thumb?.[0]?.buffer,
    });
  }

  @Delete(':productId/image')
  @Allow(NO_SELLERS, ...ADMINS)
  @ApiOperation({ summary: 'Quitar la imagen del producto' })
  removeImage(
    @CurrentActor() actor: Actor,
    @UuidParam('productId') id: string,
  ) {
    return this.products.removeImage(actor, id);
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
