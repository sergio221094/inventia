import {
  applyDecorators,
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
} from '@nestjs/common';
import { ApiForbiddenResponse } from '@nestjs/swagger';
import type { Actor, Role } from '../access/actor';

export const PUBLIC_KEY = 'auth:public';
export const ALLOW_KEY = 'auth:allow';

export interface Allowed {
  roles: Role[];
  message: string;
}

/** Endpoint sin autenticación. */
export const Public = () => SetMetadata(PUBLIC_KEY, true);

/** Restringe el endpoint a ciertos roles, con el mensaje que verá el resto. */
export const Allow = (message: string, ...roles: Role[]) =>
  applyDecorators(
    SetMetadata(ALLOW_KEY, { roles, message } satisfies Allowed),
    ApiForbiddenResponse({ description: message }),
  );

export const CurrentActor = createParamDecorator(
  (_: unknown, context: ExecutionContext): Actor =>
    context.switchToHttp().getRequest<{ actor: Actor }>().actor,
);
