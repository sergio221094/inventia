import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, finalize, share, tap, throwError } from 'rxjs';
import { ApiService } from './api.service';
import type {
  KnownUser,
  Session,
  SessionSettings,
  SessionUser,
  Welcome,
} from './auth.models';

const KEY = 'inventia.session';
const ACTIVITY_KEY = 'inventia.lastActivity';
const EXPIRED_KEY = 'inventia.expiredByInactivity';
// Sobrevive al cierre de sesión: solo se borra al cambiar de cuenta.
const KNOWN_USER_KEY = 'inventia.knownUser';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly api = inject(ApiService);
  readonly apiUrl = this.api.baseUrl;
  private refreshing?: Observable<Session>;

  /** Se lee siempre del almacenamiento: otra pestaña puede haber renovado. */
  session(): Session | null {
    const raw = sessionStorage.getItem(KEY) ?? localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  }

  /** "remember" lo definirá la configuración del comercio, no el ingreso. */
  login(username: string, password: string, remember = false) {
    return this.api.post<Session>('/auth/login', { username, password }).pipe(
      tap((session) => {
        this.save(session, remember, Date.now());
        this.rememberUser(session.user);
      }),
    );
  }

  knownUser(): KnownUser | null {
    const raw = localStorage.getItem(KNOWN_USER_KEY);
    return raw ? (JSON.parse(raw) as KnownUser) : null;
  }

  /** El dispositivo vuelve a quedar como nuevo. */
  forgetKnownUser(): void {
    localStorage.removeItem(KNOWN_USER_KEY);
  }

  /** El token de renovación sirve una sola vez: las llamadas se comparten. */
  refresh(): Observable<Session> {
    const current = this.session();
    if (!current) {
      return throwError(() => new HttpErrorResponse({ status: 401 }));
    }
    const remember = localStorage.getItem(KEY) !== null;
    this.refreshing ??= this.api
      .post<Session>('/auth/refresh', {
        refreshToken: current.refreshToken,
      })
      .pipe(
        // Renovar no es actividad del usuario: se conserva la marca anterior.
        tap((session) =>
          this.save(session, remember, this.lastActivity() ?? Date.now()),
        ),
        finalize(() => (this.refreshing = undefined)),
        share(),
      );
    return this.refreshing;
  }

  me() {
    return this.api.get<Welcome>('/auth/me').pipe(
      tap((data) => {
        this.setSessionSettings(data.sessionSettings);
        // El nombre o el usuario pudieron cambiar desde el último ingreso.
        if (this.knownUser()?.id === data.user.id) this.rememberUser(data.user);
      }),
    );
  }

  /** Actualiza en la sesión guardada la configuración que envía la API. */
  setSessionSettings(sessionSettings: SessionSettings): void {
    const current = this.session();
    this.storage()?.setItem(
      KEY,
      JSON.stringify({ ...current, sessionSettings }),
    );
  }

  /** Cierra la sesión local aunque la API no responda. */
  logout(): void {
    const current = this.session();
    this.clear();
    if (!current) return;
    this.api
      .post('/auth/logout', {
        refreshToken: current.refreshToken,
      })
      .subscribe({ error: () => undefined });
  }

  /** Momento de la última actividad del usuario en la sesión actual. */
  lastActivity(): number | null {
    const value = this.storage()?.getItem(ACTIVITY_KEY);
    return value ? Number(value) : null;
  }

  markActivity(): void {
    this.storage()?.setItem(ACTIVITY_KEY, String(Date.now()));
  }

  /** Cierra la sesión y deja el aviso para la pantalla de ingreso. */
  expire(): void {
    const storage = this.storage();
    this.logout();
    storage?.setItem(EXPIRED_KEY, 'true');
  }

  expiredByInactivity(): boolean {
    return (
      (sessionStorage.getItem(EXPIRED_KEY) ??
        localStorage.getItem(EXPIRED_KEY)) !== null
    );
  }

  clear(): void {
    for (const key of [KEY, ACTIVITY_KEY, EXPIRED_KEY]) {
      sessionStorage.removeItem(key);
      localStorage.removeItem(key);
    }
  }

  private rememberUser({ id, username, fullName }: SessionUser): void {
    localStorage.setItem(
      KNOWN_USER_KEY,
      JSON.stringify({ id, username, fullName }),
    );
  }

  /** Almacenamiento donde vive la sesión actual. */
  private storage(): Storage | null {
    if (sessionStorage.getItem(KEY) !== null) return sessionStorage;
    return localStorage.getItem(KEY) !== null ? localStorage : null;
  }

  private save(session: Session, remember: boolean, activity: number): void {
    this.clear();
    const storage = remember ? localStorage : sessionStorage;
    storage.setItem(KEY, JSON.stringify(session));
    storage.setItem(ACTIVITY_KEY, String(activity));
  }
}
