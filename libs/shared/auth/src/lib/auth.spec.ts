import {
  HttpClient,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { authInterceptor } from './auth.interceptor';
import { AuthService } from './auth.service';
import type { Session } from './auth.models';

const session = (n: number): Session => ({
  accessToken: `access-${n}`,
  refreshToken: `refresh-${n}`,
  user: { id: '1', username: 'ana', fullName: 'Ana', role: 'seller' },
});

describe('autenticación', () => {
  let auth: AuthService;
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'login', children: [] }]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    auth = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const login = (remember: boolean) => {
    auth.login('ana', 'clave', remember).subscribe();
    http.expectOne('/api/auth/login').flush(session(1));
  };

  it('guarda la sesión según "mantener la sesión iniciada"', () => {
    login(false);
    expect(localStorage.getItem('inventia.session')).toBeNull();
    expect(sessionStorage.getItem('inventia.session')).not.toBeNull();
    login(true);
    expect(localStorage.getItem('inventia.session')).not.toBeNull();
    expect(sessionStorage.getItem('inventia.session')).toBeNull();
  });

  it('renueva una sola vez ante varios 401 y reintenta', () => {
    login(true);
    const client = TestBed.inject(HttpClient);
    client.get('/api/a').subscribe();
    client.get('/api/b').subscribe();
    for (const url of ['/api/a', '/api/b']) {
      http.expectOne(url).flush(null, { status: 401, statusText: 'x' });
    }
    http.expectOne('/api/auth/refresh').flush(session(2));
    for (const url of ['/api/a', '/api/b']) {
      const retry = http.expectOne(url);
      expect(retry.request.headers.get('Authorization')).toBe(
        'Bearer access-2',
      );
      retry.flush({});
    }
  });

  it('cierra la sesión si la renovación es rechazada', () => {
    login(true);
    auth.me().subscribe({ error: () => undefined });
    http
      .expectOne('/api/auth/me')
      .flush(null, { status: 401, statusText: 'x' });
    http
      .expectOne('/api/auth/refresh')
      .flush(null, { status: 401, statusText: 'x' });
    expect(auth.session()).toBeNull();
  });

  it('recuerda al usuario del dispositivo hasta cambiar de cuenta', () => {
    login(false);
    auth.logout();
    http.expectOne('/api/auth/logout').flush(null);
    expect(auth.knownUser()).toEqual({
      id: '1',
      username: 'ana',
      fullName: 'Ana',
    });
    auth.forgetKnownUser();
    expect(auth.knownUser()).toBeNull();
  });

  it('activa el PIN, ingresa con él y lo descarta si la API lo anuló', () => {
    login(false);
    auth.enableDevicePin('clave', '4821').subscribe();
    http.expectOne('/api/auth/device-pin').flush({ deviceToken: 'd1' });
    expect(auth.hasDevicePin()).toBe(true);

    auth.loginWithDevicePin('0000').subscribe({ error: () => undefined });
    const attempt = http.expectOne('/api/auth/login/device-pin');
    expect(attempt.request.body).toEqual({ deviceToken: 'd1', pin: '0000' });
    attempt.flush(null, { status: 410, statusText: 'x' });
    expect(auth.hasDevicePin()).toBe(false);
  });

  it('al cambiar de cuenta anula también el PIN', () => {
    login(false);
    auth.enableDevicePin('clave', '4821').subscribe();
    http.expectOne('/api/auth/device-pin').flush({ deviceToken: 'd1' });
    auth.forgetKnownUser();
    http.expectOne('/api/auth/device-pin/revoke').flush(null);
    expect(auth.hasDevicePin()).toBe(false);
    expect(auth.knownUser()).toBeNull();
  });
});
