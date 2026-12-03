import type { DbContext } from '@org/db';

export const ROLES = ['platform_admin', 'tenant_admin', 'seller'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  platform_admin: 'administrador global',
  tenant_admin: 'administrador de comercio',
  seller: 'vendedor',
};

/** Usuario autenticado que hace la petición. */
export interface Actor {
  id: string;
  role: Role;
  tenantId: string | null;
}

export function dbContext(subject: { tenantId: string | null }): DbContext {
  return subject.tenantId
    ? { tenantId: subject.tenantId }
    : { platformAdmin: true };
}
