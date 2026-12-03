import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Actor } from '../access/actor';
import { LoginDto, PinLoginDto, RefreshDto } from './auth.dto';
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
