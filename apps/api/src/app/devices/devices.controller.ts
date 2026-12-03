import { Body, Controller, Delete, Get, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Actor } from '../access/actor';
import { Allow, CurrentActor } from '../auth/decorators';
import { UuidParam } from '../common/uuid-param';
import { RegisterDeviceDto } from './devices.dto';
import { DevicesService } from './devices.service';

@ApiTags('Dispositivos autorizados')
@ApiBearerAuth()
@Controller('devices')
export class DevicesController {
  constructor(private readonly devices: DevicesService) {}

  @Post()
  @Allow(
    'Solo el administrador del comercio puede registrar dispositivos.',
    'tenant_admin',
  )
  @ApiOperation({
    summary: 'Registrar un dispositivo',
    description: 'El deviceToken se muestra una sola vez.',
  })
  register(@CurrentActor() actor: Actor, @Body() body: RegisterDeviceDto) {
    return this.devices.register(actor, body.name);
  }

  @Get()
  @Allow(
    'Un vendedor no puede consultar dispositivos.',
    'platform_admin',
    'tenant_admin',
  )
  @ApiOperation({ summary: 'Listar los dispositivos visibles' })
  list(@CurrentActor() actor: Actor) {
    return this.devices.list(actor);
  }

  @Delete(':deviceId')
  @HttpCode(204)
  @Allow(
    'Solo el administrador del comercio puede revocar dispositivos.',
    'tenant_admin',
  )
  @ApiOperation({ summary: 'Revocar un dispositivo' })
  revoke(@CurrentActor() actor: Actor, @UuidParam('deviceId') id: string) {
    return this.devices.revoke(actor, id);
  }
}
