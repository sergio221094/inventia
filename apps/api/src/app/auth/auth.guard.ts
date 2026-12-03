import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Actor } from '../access/actor';
import { AuthService, type AccessPayload } from './auth.service';
import { ALLOW_KEY, PUBLIC_KEY, type Allowed } from './decorators';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly auth: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, targets)) {
      return true;
    }

    const request = context.switchToHttp().getRequest<{
      headers: { authorization?: string };
      actor?: Actor;
    }>();
    const [scheme, token] = request.headers.authorization?.split(' ') ?? [];
    if (scheme !== 'Bearer' || !token) {
      throw new UnauthorizedException('Falta el token de acceso.');
    }

    let payload: AccessPayload;
    try {
      payload = await this.jwt.verifyAsync<AccessPayload>(token);
    } catch {
      throw new UnauthorizedException('Token de acceso inválido o vencido.');
    }

    // Se revalida contra la base: desactivar un usuario, suspender un comercio
    // o revocar un dispositivo surte efecto de inmediato.
    const actor = await this.auth.resolveActor(payload);
    request.actor = actor;

    const allowed = this.reflector.getAllAndOverride<Allowed>(
      ALLOW_KEY,
      targets,
    );
    if (allowed && !allowed.roles.includes(actor.role)) {
      throw new ForbiddenException(allowed.message);
    }
    return true;
  }
}
