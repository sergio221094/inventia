import { Injectable, inject } from '@angular/core';
import { ApiService } from './api.service';

export interface Tenant {
  id: string;
  name: string;
  taxId?: string | null;
  status: 'active' | 'suspended';
}

export interface NewTenant {
  name: string;
  /** NIT o cédula. */
  taxId?: string;
}

export interface NewPointOfSale {
  name: string;
  address?: string;
}

export interface PointOfSale {
  id: string;
  name: string;
  address: string | null;
  active: boolean;
}

export interface PointOfSaleWithTenant extends PointOfSale {
  tenantName: string;
}

export interface TenantChanges {
  name: string;
  taxId: string | null;
}

export interface PointOfSaleChanges {
  name?: string;
  address?: string | null;
  active?: boolean;
}

@Injectable({ providedIn: 'root' })
export class TenantsApi {
  private readonly api = inject(ApiService);

  list() {
    return this.api.get<Tenant[]>('/tenants');
  }

  create(tenant: NewTenant) {
    return this.api.post<Tenant>('/tenants', tenant);
  }

  get(id: string) {
    return this.api.get<Tenant>(`/tenants/${id}`);
  }

  update(id: string, changes: TenantChanges) {
    return this.api.patch<Tenant>(`/tenants/${id}`, changes);
  }

  setStatus(id: string, status: Tenant['status']) {
    return this.api.patch<Tenant>(`/tenants/${id}/status`, { status });
  }

  pointOfSale(id: string) {
    return this.api.get<PointOfSaleWithTenant>(`/points-of-sale/${id}`);
  }

  updatePointOfSale(id: string, changes: PointOfSaleChanges) {
    return this.api.patch<PointOfSaleWithTenant>(
      `/points-of-sale/${id}`,
      changes,
    );
  }

  allPointsOfSale() {
    return this.api.get<PointOfSaleWithTenant[]>('/points-of-sale');
  }

  pointsOfSale(tenantId: string) {
    return this.api.get<PointOfSale[]>(`/tenants/${tenantId}/points-of-sale`);
  }

  createPointOfSale(tenantId: string, pointOfSale: NewPointOfSale) {
    return this.api.post<PointOfSale>(
      `/tenants/${tenantId}/points-of-sale`,
      pointOfSale,
    );
  }
}
