import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { Actor } from '../access/actor';

/**
 * Comercio sobre el que opera la petición. El administrador global no
 * pertenece a ninguno, así que debe indicarlo (`tenantId`); los demás roles
 * operan siempre en el suyo y no pueden apuntar a otro.
 */
export function scopeTenant(actor: Actor, requested?: string): string {
  if (actor.role === 'platform_admin') {
    if (!requested) {
      throw new BadRequestException(
        'Indica el comercio (tenantId) sobre el que operas.',
      );
    }
    return requested;
  }
  if (requested && requested !== actor.tenantId) {
    throw new ForbiddenException('Solo puedes operar en tu propio comercio.');
  }
  return actor.tenantId as string;
}
