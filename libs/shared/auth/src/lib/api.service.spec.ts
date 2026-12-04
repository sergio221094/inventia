import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ApiService } from './api.service';

describe('ApiService', () => {
  it('registra petición y respuesta sin mostrar secretos', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const body = { username: 'ana', password: 'clave' };
    let received: unknown;

    TestBed.inject(ApiService)
      .post('/auth/login', body)
      .subscribe((response) => (received = response));
    const request = TestBed.inject(HttpTestingController).expectOne(
      '/api/auth/login',
    );
    expect(request.request.body).toEqual(body);
    request.flush({ accessToken: 'secreto' });

    expect(received).toEqual({ accessToken: 'secreto' });
    expect(log.mock.calls).toEqual([
      ['[API] → POST /api/auth/login', { username: 'ana', password: '***' }],
      ['[API] ← 200 POST /api/auth/login', { accessToken: '***' }],
    ]);
    log.mockRestore();
  });
});
