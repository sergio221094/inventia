/**
 * Reglas de negocio por rol. Son funciones puras: cada una lanza una excepción
 * con un mensaje indicativo cuando la operación no está permitida.
 */
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { Actor, Role } from './actor';

export interface NewUser {
  role: Role;
  tenantId?: string;
  pin?: string;
  pointOfSaleIds?: string[];
}

/** Un administrador de comercio solo ve su comercio. */
export function assertTenantVisible(actor: Actor, tenantId: string): void {
  if (actor.role !== 'platform_admin' && actor.tenantId !== tenantId) {
    throw new NotFoundException('Comercio no encontrado.');
  }
}

/** Valida la creación de un usuario y devuelve el comercio al que pertenecerá. */
export function resolveNewUserTenant(actor: Actor, user: NewUser): string {
  if (user.role === 'platform_admin') {
    throw new ForbiddenException(
      'Un administrador global no se puede crear desde la app: el primero se carga con el seed y los demás se crean directamente en la base de datos.',
    );
  }
  if (actor.role === 'seller') {
    throw new ForbiddenException('Un vendedor no puede crear usuarios.');
  }
  if (actor.role === 'tenant_admin') {
    if (user.role !== 'seller') {
      throw new ForbiddenException(
        'Un administrador de comercio solo puede crear vendedores.',
      );
    }
    if (user.tenantId && user.tenantId !== actor.tenantId) {
      throw new ForbiddenException(
        'Solo puedes crear usuarios en tu propio comercio.',
      );
    }
  }

  const tenantId =
    actor.role === 'tenant_admin' ? actor.tenantId : user.tenantId;
  if (!tenantId) {
    throw new BadRequestException(
      'Indica el comercio (tenantId) al que pertenecerá el usuario.',
    );
  }

  if (user.pointOfSaleIds?.length && user.role !== 'seller') {
    throw new BadRequestException(
      'A un administrador de comercio no se le asignan puntos de venta: ya tiene acceso a todo su comercio.',
    );
  }
  if (user.pin !== undefined) {
    if (user.role !== 'seller') {
      throw new BadRequestException('El PIN solo se asigna a vendedores.');
    }
    assertCanManagePin(actor);
  }
  return tenantId;
}

export function assertCanReceivePointOfSale(target: { role: Role }): void {
  if (target.role === 'platform_admin') {
    throw new BadRequestException(
      'No se pueden asignar puntos de venta a un administrador global: no pertenece a ningún comercio y ya ve todos.',
    );
  }
  if (target.role === 'tenant_admin') {
    throw new BadRequestException(
      'No se pueden asignar puntos de venta a un administrador de comercio: ya tiene acceso a todo su comercio.',
    );
  }
}

export function assertCanReceiveTenant(target: { role: Role }): void {
  if (target.role === 'seller') {
    throw new BadRequestException(
      'No se puede asignar una tienda a un vendedor: su comercio se define al crearlo y solo se le asignan puntos de venta de ese comercio (POST /api/users/{userId}/points-of-sale).',
    );
  }
  if (target.role === 'platform_admin') {
    throw new BadRequestException(
      'No se puede asignar una tienda a un administrador global: no pertenece a ningún comercio.',
    );
  }
}

export function assertCanChangeStatus(
  actor: Actor,
  target: { role: Role },
): void {
  if (target.role === 'platform_admin') {
    throw new ForbiddenException(
      'Los administradores globales se gestionan directamente en la base de datos.',
    );
  }
  if (actor.role === 'tenant_admin' && target.role !== 'seller') {
    throw new ForbiddenException(
      'Un administrador de comercio solo puede activar o desactivar vendedores.',
    );
  }
}

export function assertCanManagePin(
  actor: Actor,
  target?: { role: Role },
): void {
  if (actor.role !== 'tenant_admin') {
    throw new ForbiddenException(
      'Solo el administrador del comercio puede asignar o reiniciar el PIN.',
    );
  }
  if (target && target.role !== 'seller') {
    throw new BadRequestException('El PIN solo se asigna a vendedores.');
  }
}

/** Quién puede modificar los datos o la contraseña de otro usuario. */
export function assertCanEditUser(actor: Actor, target: { role: Role }): void {
  if (target.role === 'platform_admin') {
    throw new ForbiddenException(
      'Los administradores globales se gestionan directamente en la base de datos.',
    );
  }
  if (actor.role === 'seller') {
    throw new ForbiddenException('Un vendedor no puede modificar usuarios.');
  }
  if (actor.role === 'tenant_admin' && target.role !== 'seller') {
    throw new ForbiddenException(
      'Un administrador de comercio solo puede modificar vendedores.',
    );
  }
}

/** A quién se le puede personalizar la configuración de sesión. */
export function assertCanConfigureUser(
  actor: Actor,
  target: { id: string; role: Role },
): void {
  if (actor.role === 'seller') {
    throw new ForbiddenException(
      'Un vendedor no puede administrar la configuración.',
    );
  }
  if (actor.id === target.id) {
    throw new BadRequestException(
      'Tu propia configuración se cambia en la configuración general.',
    );
  }
  if (actor.role === 'tenant_admin' && target.role !== 'seller') {
    throw new ForbiddenException(
      'Un administrador de comercio solo puede configurar a sus vendedores.',
    );
  }
}
