import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Actor } from '../access/actor';
import { Allow, CurrentActor } from '../auth/decorators';
import { UuidParam } from '../common/uuid-param';
import {
  AssignPointOfSaleDto,
  AssignTenantDto,
  CreateUserDto,
  ListUsersQuery,
  PasswordDto,
  PinDto,
  UpdateUserDto,
  UserStatusDto,
} from './users.dto';
import { UsersService } from './users.service';

const ADMINS = ['platform_admin', 'tenant_admin'] as const;

@ApiTags('Usuarios y asignaciones')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Post()
  @Allow('Un vendedor no puede crear usuarios.', ...ADMINS)
  @ApiOperation({ summary: 'Crear un administrador de comercio o un vendedor' })
  create(@CurrentActor() actor: Actor, @Body() body: CreateUserDto) {
    return this.users.create(actor, body);
  }

  @Get()
  @Allow('Un vendedor no puede consultar usuarios.', ...ADMINS)
  @ApiOperation({ summary: 'Listar los usuarios visibles' })
  list(@CurrentActor() actor: Actor, @Query() query: ListUsersQuery) {
    return this.users.list(actor, query);
  }

  @Get(':userId')
  @Allow('Un vendedor no puede consultar usuarios.', ...ADMINS)
  @ApiOperation({ summary: 'Consultar un usuario' })
  get(@CurrentActor() actor: Actor, @UuidParam('userId') id: string) {
    return this.users.get(actor, id);
  }

  @Patch(':userId')
  @Allow('Un vendedor no puede modificar usuarios.', ...ADMINS)
  @ApiOperation({ summary: 'Modificar los datos de un usuario' })
  update(
    @CurrentActor() actor: Actor,
    @UuidParam('userId') id: string,
    @Body() body: UpdateUserDto,
  ) {
    return this.users.update(actor, id, body);
  }

  @Put(':userId/password')
  @HttpCode(204)
  @Allow('Un vendedor no puede restablecer contraseñas.', ...ADMINS)
  @ApiOperation({ summary: 'Restablecer la contraseña de un usuario' })
  resetPassword(
    @CurrentActor() actor: Actor,
    @UuidParam('userId') id: string,
    @Body() body: PasswordDto,
  ) {
    return this.users.resetPassword(actor, id, body.password);
  }

  @Patch(':userId/status')
  @Allow('Un vendedor no puede activar ni desactivar usuarios.', ...ADMINS)
  @ApiOperation({ summary: 'Activar o desactivar un usuario' })
  setStatus(
    @CurrentActor() actor: Actor,
    @UuidParam('userId') id: string,
    @Body() body: UserStatusDto,
  ) {
    return this.users.setStatus(actor, id, body.active);
  }

  @Put(':userId/pin')
  @HttpCode(204)
  @Allow(
    'Solo el administrador del comercio puede asignar o reiniciar el PIN.',
    'tenant_admin',
  )
  @ApiOperation({ summary: 'Asignar o reiniciar el PIN de un vendedor' })
  setPin(
    @CurrentActor() actor: Actor,
    @UuidParam('userId') id: string,
    @Body() body: PinDto,
  ) {
    return this.users.setPin(actor, id, body.pin);
  }

  @Put(':userId/tenant')
  @Allow(
    'Solo el administrador global puede asignar una tienda a un usuario.',
    'platform_admin',
  )
  @ApiOperation({
    summary: 'Asignar una tienda (comercio) a un administrador de comercio',
  })
  assignTenant(
    @CurrentActor() actor: Actor,
    @UuidParam('userId') id: string,
    @Body() body: AssignTenantDto,
  ) {
    return this.users.assignTenant(actor, id, body.tenantId);
  }

  @Post(':userId/points-of-sale')
  @Allow('Un vendedor no puede asignar puntos de venta.', ...ADMINS)
  @ApiOperation({ summary: 'Asignar un punto de venta a un vendedor' })
  assignPointOfSale(
    @CurrentActor() actor: Actor,
    @UuidParam('userId') id: string,
    @Body() body: AssignPointOfSaleDto,
  ) {
    return this.users.assignPointOfSale(actor, id, body.pointOfSaleId);
  }

  @Delete(':userId/points-of-sale/:pointOfSaleId')
  @HttpCode(204)
  @Allow('Un vendedor no puede quitar puntos de venta.', ...ADMINS)
  @ApiOperation({ summary: 'Quitar un punto de venta a un vendedor' })
  unassignPointOfSale(
    @CurrentActor() actor: Actor,
    @UuidParam('userId') id: string,
    @UuidParam('pointOfSaleId') pointOfSaleId: string,
  ) {
    return this.users.unassignPointOfSale(actor, id, pointOfSaleId);
  }
}
