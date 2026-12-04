import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Actor } from '../access/actor';
import { Allow, CurrentActor } from '../auth/decorators';
import { UuidParam } from '../common/uuid-param';
import { UpdatePointOfSaleDto } from './tenants.dto';
import { TenantsService } from './tenants.service';

const ADMINS = ['platform_admin', 'tenant_admin'] as const;
const NO_SELLERS =
  'Un vendedor no puede consultar comercios ni administrarlos.';

@ApiTags('Comercios (tiendas)')
@ApiBearerAuth()
@Controller('points-of-sale')
export class PointsOfSaleController {
  constructor(private readonly tenants: TenantsService) {}

  @Get()
  @Allow(NO_SELLERS, ...ADMINS)
  @ApiOperation({ summary: 'Listar los puntos de venta visibles' })
  list(@CurrentActor() actor: Actor) {
    return this.tenants.listAllPointsOfSale(actor);
  }

  @Get(':pointOfSaleId')
  @Allow(NO_SELLERS, ...ADMINS)
  @ApiOperation({ summary: 'Consultar un punto de venta' })
  get(@CurrentActor() actor: Actor, @UuidParam('pointOfSaleId') id: string) {
    return this.tenants.getPointOfSale(actor, id);
  }

  @Patch(':pointOfSaleId')
  @Allow(
    'Solo el administrador global puede editar o suspender puntos de venta.',
    'platform_admin',
  )
  @ApiOperation({ summary: 'Editar, suspender o reactivar un punto de venta' })
  update(
    @CurrentActor() actor: Actor,
    @UuidParam('pointOfSaleId') id: string,
    @Body() body: UpdatePointOfSaleDto,
  ) {
    return this.tenants.updatePointOfSale(actor, id, body);
  }
}
