import type { Actor } from './actor';
import {
  assertCanChangeStatus,
  assertCanConfigureUser,
  assertCanEditUser,
  assertCanManagePin,
  assertCanReceivePointOfSale,
  assertCanReceiveTenant,
  assertTenantVisible,
  resolveNewUserTenant,
} from './policy';

const platform: Actor = { id: 'p', role: 'platform_admin', tenantId: null };
const admin: Actor = { id: 'a', role: 'tenant_admin', tenantId: 't1' };
const seller: Actor = { id: 's', role: 'seller', tenantId: 't1' };

describe('reglas por rol', () => {
  it('limita quién modifica a quién', () => {
    expect(() =>
      assertCanEditUser(platform, { role: 'tenant_admin' }),
    ).not.toThrow();
    expect(() => assertCanEditUser(admin, { role: 'seller' })).not.toThrow();
    expect(() => assertCanEditUser(admin, { role: 'tenant_admin' })).toThrow(
      /solo puede modificar vendedores/,
    );
    expect(() =>
      assertCanEditUser(platform, { role: 'platform_admin' }),
    ).toThrow(/base de datos/);
    expect(() => assertCanEditUser(seller, { role: 'seller' })).toThrow(
      /no puede modificar/,
    );
  });

  it('limita a quién se configura la sesión', () => {
    const other = (role: Actor['role']) => ({ id: 'otro', role });
    for (const role of ['platform_admin', 'tenant_admin', 'seller'] as const) {
      expect(() => assertCanConfigureUser(platform, other(role))).not.toThrow();
    }
    expect(() => assertCanConfigureUser(admin, other('seller'))).not.toThrow();
    expect(() => assertCanConfigureUser(admin, other('tenant_admin'))).toThrow(
      /solo puede configurar a sus vendedores/,
    );
    expect(() => assertCanConfigureUser(seller, other('seller'))).toThrow();
    expect(() => assertCanConfigureUser(platform, platform)).toThrow(
      /configuración general/,
    );
  });

  it('nadie crea administradores globales', () => {
    for (const actor of [platform, admin, seller]) {
      expect(() =>
        resolveNewUserTenant(actor, { role: 'platform_admin' }),
      ).toThrow(/no se puede crear desde la app/);
    }
  });

  it('el administrador global crea en cualquier comercio, indicándolo', () => {
    expect(
      resolveNewUserTenant(platform, { role: 'tenant_admin', tenantId: 't2' }),
    ).toBe('t2');
    expect(() => resolveNewUserTenant(platform, { role: 'seller' })).toThrow(
      /tenantId/,
    );
  });

  it('el administrador de comercio solo crea vendedores propios', () => {
    expect(resolveNewUserTenant(admin, { role: 'seller' })).toBe('t1');
    expect(() => resolveNewUserTenant(admin, { role: 'tenant_admin' })).toThrow(
      /solo puede crear vendedores/,
    );
    expect(() =>
      resolveNewUserTenant(admin, { role: 'seller', tenantId: 't2' }),
    ).toThrow(/propio comercio/);
  });

  it('un vendedor no crea usuarios', () => {
    expect(() => resolveNewUserTenant(seller, { role: 'seller' })).toThrow(
      /no puede crear usuarios/,
    );
  });

  it('solo los vendedores reciben puntos de venta', () => {
    expect(() => assertCanReceivePointOfSale({ role: 'seller' })).not.toThrow();
    expect(() =>
      assertCanReceivePointOfSale({ role: 'tenant_admin' }),
    ).toThrow();
    expect(() =>
      assertCanReceivePointOfSale({ role: 'platform_admin' }),
    ).toThrow();
  });

  it('solo los administradores de comercio reciben una tienda', () => {
    expect(() =>
      assertCanReceiveTenant({ role: 'tenant_admin' }),
    ).not.toThrow();
    expect(() => assertCanReceiveTenant({ role: 'seller' })).toThrow(
      /No se puede asignar una tienda a un vendedor/,
    );
    expect(() => assertCanReceiveTenant({ role: 'platform_admin' })).toThrow();
  });

  it('el administrador de comercio no ve ni cambia lo ajeno', () => {
    expect(() => assertTenantVisible(admin, 't2')).toThrow(/no encontrado/);
    expect(() => assertTenantVisible(platform, 't2')).not.toThrow();
    expect(() =>
      assertCanChangeStatus(admin, { role: 'tenant_admin' }),
    ).toThrow();
  });

  it('el PIN lo maneja el administrador de comercio sobre vendedores', () => {
    expect(() => assertCanManagePin(admin, { role: 'seller' })).not.toThrow();
    expect(() => assertCanManagePin(admin, { role: 'tenant_admin' })).toThrow();
    expect(() => assertCanManagePin(platform, { role: 'seller' })).toThrow();
  });
});
