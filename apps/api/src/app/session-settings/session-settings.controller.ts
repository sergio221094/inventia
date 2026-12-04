import { Body, Controller, Delete, Get, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Actor } from '../access/actor';
import { Allow, CurrentActor } from '../auth/decorators';
import { UuidParam } from '../common/uuid-param';
import { SessionSettingsDto } from './session-settings.dto';
import { SessionSettingsService } from './session-settings.service';

const ADMINS = ['platform_admin', 'tenant_admin'] as const;
const NO_SELLERS = 'Un vendedor no puede administrar la configuración.';

@ApiTags('Configuración de sesión')
@ApiBearerAuth()
@Controller('session-settings')
export class SessionSettingsController {
  constructor(private readonly settings: SessionSettingsService) {}

  @Get()
  @Allow(NO_SELLERS, ...ADMINS)
  @ApiOperation({ summary: 'Consultar la configuración general de sesión' })
  get(@CurrentActor() actor: Actor) {
    return this.settings.get(actor);
  }

  @Put()
  @Allow(NO_SELLERS, ...ADMINS)
  @ApiOperation({
    summary: 'Guardar la configuración general de sesión',
    description:
      'La del administrador de comercio aplica a todo su comercio; la del administrador global, a los administradores globales.',
  })
  save(@CurrentActor() actor: Actor, @Body() body: SessionSettingsDto) {
    return this.settings.save(actor, body);
  }

  @Get('users')
  @Allow(NO_SELLERS, ...ADMINS)
  @ApiOperation({ summary: 'Listar la configuración de cada usuario' })
  listUsers(@CurrentActor() actor: Actor) {
    return this.settings.listUsers(actor);
  }

  @Put('users')
  @Allow(NO_SELLERS, ...ADMINS)
  @ApiOperation({
    summary: 'Aplicar la misma configuración a todos los usuarios',
    description:
      'Reemplaza las personalizadas. Alcanza a los mismos usuarios del listado.',
  })
  saveAllUsers(@CurrentActor() actor: Actor, @Body() body: SessionSettingsDto) {
    return this.settings.setAllUsers(actor, body);
  }

  @Delete('users')
  @Allow(NO_SELLERS, ...ADMINS)
  @ApiOperation({ summary: 'Devolver a todos a la configuración general' })
  resetAllUsers(@CurrentActor() actor: Actor) {
    return this.settings.setAllUsers(actor, null);
  }

  @Get('users/:userId')
  @Allow(NO_SELLERS, ...ADMINS)
  @ApiOperation({ summary: 'Consultar la configuración de un usuario' })
  getUser(@CurrentActor() actor: Actor, @UuidParam('userId') id: string) {
    return this.settings.getUser(actor, id);
  }

  @Put('users/:userId')
  @Allow(NO_SELLERS, ...ADMINS)
  @ApiOperation({ summary: 'Personalizar la configuración de un usuario' })
  saveUser(
    @CurrentActor() actor: Actor,
    @UuidParam('userId') id: string,
    @Body() body: SessionSettingsDto,
  ) {
    return this.settings.setUser(actor, id, body);
  }

  @Delete('users/:userId')
  @Allow(NO_SELLERS, ...ADMINS)
  @ApiOperation({ summary: 'Volver a la configuración general' })
  resetUser(@CurrentActor() actor: Actor, @UuidParam('userId') id: string) {
    return this.settings.setUser(actor, id, null);
  }
}
