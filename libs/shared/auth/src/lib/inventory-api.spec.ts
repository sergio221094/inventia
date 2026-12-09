import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { InventoryApi } from './inventory-api';

describe('InventoryApi', () => {
  let api: InventoryApi;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    api = TestBed.inject(InventoryApi);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('el detalle no envía tenantId: la API no lo admite y lo deduce del producto', () => {
    api.product('p1', 'sede-1').subscribe();
    const req = http.expectOne((r) => r.url.startsWith('/api/products/p1'));
    expect(req.request.url).not.toContain('tenantId');
    expect(req.request.url).toContain('pointOfSaleId=sede-1');
    req.flush({});
  });

  it('el listado y la búsqueda por código sí aceptan tenantId y sede', () => {
    api
      .products({ tenantId: 't1', pointOfSaleId: 's1', search: 'a' })
      .subscribe();
    const list = http.expectOne((r) => r.url.startsWith('/api/products?'));
    expect(list.request.url).toContain('tenantId=t1');
    expect(list.request.url).toContain('pointOfSaleId=s1');
    list.flush({});

    api.lookup('123', 't1', 's1').subscribe();
    const lookup = http.expectOne((r) =>
      r.url.startsWith('/api/products/lookup'),
    );
    expect(lookup.request.url).toContain('code=123');
    expect(lookup.request.url).toContain('pointOfSaleId=s1');
    lookup.flush({});
  });
});
