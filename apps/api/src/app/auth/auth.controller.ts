import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Actor } from '../access/actor';
import {
  DevicePinLoginDto,
  DevicePinSetupDto,
  DeviceTokenDto,
  LoginDto,
  PinLoginDto,
  RefreshDto,
} from './auth.dto';
import { AuthService } from './auth.service';
import { CurrentActor, Public } from './decorators';

@ApiTags('Autenticación')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  @ApiOperation({ summary: 'Ingresar con usuario y contraseña' })
  login(@Body() body: LoginDto) {
    return this.auth.login(body.username, body.password);
  }

  @Public()
  @Post('login/pin')
  @HttpCode(200)
  @ApiOperation({ summary: 'Ingresar con PIN en un dispositivo autorizado' })
  loginWithPin(@Body() body: PinLoginDto) {
    return this.auth.loginWithPin(body.deviceToken, body.username, body.pin);
  }

  @Public()
  @Post('login/device-pin')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Ingresar con el PIN personal del teléfono',
    description: 'Tras 5 PIN errados se anula y responde 410.',
  })
  loginWithDevicePin(@Body() body: DevicePinLoginDto) {
    return this.auth.loginWithDevicePin(body.deviceToken, body.pin);
  }

  @Post('device-pin')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Activar un PIN personal en este teléfono',
    description: 'El deviceToken se muestra una sola vez.',
  })
  createDevicePin(
    @CurrentActor() actor: Actor,
    @Body() body: DevicePinSetupDto,
  ) {
    return this.auth.createDevicePin(actor, body.password, body.pin);
  }

  // Público: quien tiene el token puede anularlo, también sin sesión.
  @Public()
  @Post('device-pin/revoke')
  @HttpCode(204)
  @ApiOperation({ summary: 'Anular el PIN personal de un teléfono' })
  revokeDevicePin(@Body() body: DeviceTokenDto) {
    return this.auth.revokeDevicePin(body.deviceToken);
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  @ApiOperation({ summary: 'Renovar la sesión' })
  refresh(@Body() body: RefreshDto) {
    return this.auth.refresh(body.refreshToken);
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  @ApiOperation({ summary: 'Cerrar la sesión' })
  logout(@Body() body: RefreshDto) {
    return this.auth.logout(body.refreshToken);
  }

  @Get('me')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Pantalla de bienvenida: usuario, comercio y puntos de venta',
  })
  me(@CurrentActor() actor: Actor) {
    return this.auth.welcome(actor);
  }
}
