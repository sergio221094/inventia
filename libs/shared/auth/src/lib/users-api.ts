import { Injectable, inject } from '@angular/core';
import { ApiService } from './api.service';
import type { Role, SessionUser } from './auth.models';

export type ManagedRole = Exclude<Role, 'platform_admin'>;

export interface NewUser {
  role: ManagedRole;
  username: string;
  fullName: string;
  /** Obligatorio; la API quita espacios, guiones y paréntesis. */
  phone: string;
  password: string;
  /** Solo lo envía el administrador global; la API deduce el de los demás. */
  tenantId?: string;
  /** Solo vendedores. */
  pointOfSaleIds?: string[];
}

export interface User {
  id: string;
  username: string;
  fullName: string;
  /** Normalizado (solo dígitos y «+»); nulo en usuarios anteriores al campo. */
  phone: string | null;
  role: Role;
  tenantId: string | null;
  active: boolean;
  pointsOfSale: { id: string; name: string }[];
}

export type UserChanges = Partial<
  Pick<User, 'username' | 'fullName' | 'active'> & {
    phone: string;
    tenantId: string;
    pointOfSaleIds: string[];
  }
>;

/** Roles que cada administrador puede modificar; la API aplica la misma regla. */
export function manageableRoles(role: Role | undefined): ManagedRole[] {
  if (role === 'platform_admin') return ['seller', 'tenant_admin'];
  return role === 'tenant_admin' ? ['seller'] : [];
}

@Injectable({ providedIn: 'root' })
export class UsersApi {
  private readonly api = inject(ApiService);

  list() {
    return this.api.get<User[]>('/users');
  }

  get(id: string) {
    return this.api.get<User>(`/users/${id}`);
  }

  create(user: NewUser) {
    return this.api.post<SessionUser>('/users', user);
  }

  update(id: string, changes: UserChanges) {
    return this.api.patch<User>(`/users/${id}`, changes);
  }

  resetPassword(id: string, password: string) {
    return this.api.put<void>(`/users/${id}/password`, { password });
  }
}
