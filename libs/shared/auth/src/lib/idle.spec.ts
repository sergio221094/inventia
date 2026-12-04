import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from './auth.service';
import { IdleService } from './idle';
import { SessionSettingsService } from './session-settings';
import type { SessionSettings } from './auth.models';

const MINUTE = 60 * 1000;
const session = {
  accessToken: 'a',
  refreshToken: 'r',
  user: { id: '1', username: 'ana', fullName: 'Ana', role: 'seller' },
};

describe('cierre por inactividad', () => {
  let auth: AuthService;
  let http: HttpTestingController;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    localStorage.clear();
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'login', children: [] }]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    auth = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const login = (remember = false, sessionSettings?: SessionSettings) => {
    auth.login('ana', 'clave', remember).subscribe();
    http.expectOne('/api/auth/login').flush({ ...session, sessionSettings });
  };

  it('cierra la sesión a los 3 minutos sin actividad', () => {
    login();
    TestBed.inject(IdleService).start();
    vi.advanceTimersByTime(3 * MINUTE - 1000);
    expect(auth.session()).not.toBeNull();
    vi.advanceTimersByTime(1000);
    expect(auth.session()).toBeNull();
    expect(auth.expiredByInactivity()).toBe(true);
    http.expectOne('/api/auth/logout').flush(null);
  });

  it('respeta los minutos que envía la API', () => {
    login(false, { idleLogout: true, idleMinutes: 10 });
    TestBed.inject(IdleService).start();
    vi.advanceTimersByTime(9 * MINUTE);
    expect(auth.session()).not.toBeNull();
    vi.advanceTimersByTime(MINUTE);
    expect(auth.session()).toBeNull();
    http.expectOne('/api/auth/logout').flush(null);
  });

  it('no cierra la sesión si está desactivado', () => {
    login(false, { idleLogout: false, idleMinutes: 3 });
    TestBed.inject(IdleService).start();
    vi.advanceTimersByTime(60 * MINUTE);
    expect(auth.session()).not.toBeNull();
  });

  it('aplica de inmediato lo que se guarda en la API', () => {
    login();
    const settings = { idleLogout: false, idleMinutes: 3 };
    TestBed.inject(SessionSettingsService).saveGeneral(settings).subscribe();
    const request = http.expectOne('/api/session-settings');
    expect(request.request.method).toBe('PUT');
    request.flush(settings);
    // La que aplica a la sesión la decide la API.
    http.expectOne('/api/auth/me').flush({ sessionSettings: settings });
    expect(auth.session()?.sessionSettings).toEqual(settings);
  });

  it('la actividad reinicia el contador', () => {
    login();
    TestBed.inject(IdleService).start();
    vi.advanceTimersByTime(2 * MINUTE);
    document.dispatchEvent(new Event('keydown'));
    vi.advanceTimersByTime(2 * MINUTE);
    expect(auth.session()).not.toBeNull();
  });

  it('cierra al abrir la app una sesión recordada ya vencida', () => {
    login(true);
    vi.setSystemTime(Date.now() + 10 * MINUTE);
    TestBed.inject(IdleService).start();
    expect(auth.session()).toBeNull();
    http.expectOne('/api/auth/logout').flush(null);
  });

  it('renovar el token no cuenta como actividad', () => {
    login();
    const before = auth.lastActivity();
    vi.advanceTimersByTime(MINUTE);
    auth.refresh().subscribe();
    http.expectOne('/api/auth/refresh').flush(session);
    expect(auth.lastActivity()).toBe(before);
  });

  it('un nuevo ingreso quita el aviso', () => {
    login();
    auth.expire();
    http.expectOne('/api/auth/logout').flush(null);
    login();
    expect(auth.expiredByInactivity()).toBe(false);
  });
});
