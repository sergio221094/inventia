export type Role = 'platform_admin' | 'tenant_admin' | 'seller';

export interface SessionUser {
  id: string;
  username: string;
  fullName: string;
  role: Role;
}

export interface Session {
  accessToken: string;
  refreshToken: string;
  user: SessionUser;
}

export interface Welcome {
  message: string;
  user: SessionUser;
  tenant: { id: string; name: string } | null;
  pointsOfSale: { id: string; name: string }[];
}
