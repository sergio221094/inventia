import { Body, Controller, Get, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Actor } from '../access/actor';
import { Allow, CurrentActor } from '../auth/decorators';
import { UuidParam } from '../common/uuid-param';
import {
  CreatePointOfSaleDto,
  CreateTenantDto,
  TenantStatusDto,
  UpdateTenantDto,
} from './tenants.dto';
import { TenantsService } from './tenants.service';

const ADMINS = ['platform_admin', 'tenant_admin'] as const;
const NO_SELLERS =
  'Un vendedor no puede consultar comercios ni administrarlos.';

@ApiTags('Comercios (tiendas)')
@ApiBearerAuth()
@Controller('tenants')
export class TenantsController {
  constructor(private readonly tenants: TenantsService) {}

  @Post()
  @Allow(
    'Solo el administrador global puede crear comercios.',
    'platform_admin',
  )
  @ApiOperation({ summary: 'Crear un comercio (tienda)' })
  create(@CurrentActor() actor: Actor, @Body() body: CreateTenantDto) {
    return this.tenants.create(actor, body);
  }

  @Get()
  @Allow(NO_SELLERS, ...ADMINS)
  @ApiOperation({ summary: 'Listar los comercios visibles' })
  list(@CurrentActor() actor: Actor) {
    return this.tenants.list(actor);
  }

  @Get(':tenantId')
  @Allow(NO_SELLERS, ...ADMINS)
  @ApiOperation({ summary: 'Consultar un comercio' })
  get(@CurrentActor() actor: Actor, @UuidParam('tenantId') id: string) {
    return this.tenants.get(actor, id);
  }

  @Patch(':tenantId')
  @Allow(
    'Solo el administrador global puede editar comercios.',
    'platform_admin',
  )
  @ApiOperation({ summary: 'Editar un comercio' })
  update(
    @CurrentActor() actor: Actor,
    @UuidParam('tenantId') id: string,
    @Body() body: UpdateTenantDto,
  ) {
    return this.tenants.update(actor, id, body);
  }

  @Patch(':tenantId/status')
  @Allow(
    'Solo el administrador global puede suspender o reactivar comercios.',
    'platform_admin',
  )
  @ApiOperation({ summary: 'Suspender o reactivar un comercio' })
  setStatus(
    @CurrentActor() actor: Actor,
    @UuidParam('tenantId') id: string,
    @Body() body: TenantStatusDto,
  ) {
    return this.tenants.update(actor, id, { status: body.status });
  }

  @Post(':tenantId/points-of-sale')
  @Allow(
    'Solo el administrador global puede crear puntos de venta.',
    'platform_admin',
  )
  @ApiOperation({ summary: 'Crear un punto de venta en un comercio' })
  createPointOfSale(
    @CurrentActor() actor: Actor,
    @UuidParam('tenantId') tenantId: string,
    @Body() body: CreatePointOfSaleDto,
  ) {
    return this.tenants.createPointOfSale(actor, tenantId, body);
  }

  @Get(':tenantId/points-of-sale')
  @Allow(NO_SELLERS, ...ADMINS)
  @ApiOperation({ summary: 'Listar los puntos de venta de un comercio' })
  listPointsOfSale(
    @CurrentActor() actor: Actor,
    @UuidParam('tenantId') tenantId: string,
  ) {
    return this.tenants.listPointsOfSale(actor, tenantId);
  }
}
