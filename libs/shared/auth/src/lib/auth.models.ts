export type Role = 'platform_admin' | 'tenant_admin' | 'seller';

export const ROLE_LABELS: Record<Role, string> = {
  platform_admin: 'Administrador global',
  tenant_admin: 'Administrador de comercio',
  seller: 'Vendedor',
};

export const isAdmin = (role: Role | undefined) =>
  role === 'platform_admin' || role === 'tenant_admin';

export interface SessionUser {
  id: string;
  username: string;
  fullName: string;
  role: Role;
  /** Nulo para el administrador global. */
  tenantId?: string | null;
}

/** Último usuario que ingresó en este dispositivo. No guarda credenciales. */
export type KnownUser = Pick<SessionUser, 'id' | 'username' | 'fullName'>;

export interface SessionSettings {
  idleLogout: boolean;
  idleMinutes: number;
}

/** La general de un comercio, o la de los administradores globales. */
export interface GeneralSessionSettings extends SessionSettings {
  /** Quien consulta tiene una personalizada que prevalece. */
  personalized: boolean;
}

export interface UserSessionSettings extends SessionSettings {
  phone: string | null;
  id: string;
  username: string;
  fullName: string;
  role: Role;
  tenantName: string | null;
  personalized: boolean;
}

export interface Session {
  accessToken: string;
  refreshToken: string;
  user: SessionUser;
  sessionSettings?: SessionSettings;
}

export interface Welcome {
  message: string;
  user: SessionUser;
  tenant: { id: string; name: string } | null;
  pointsOfSale: { id: string; name: string }[];
  sessionSettings: SessionSettings;
}
