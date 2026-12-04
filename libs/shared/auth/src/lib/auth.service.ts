import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, InjectionToken, inject } from '@angular/core';
import { Observable, finalize, share, tap, throwError } from 'rxjs';
import type { Session, Welcome } from './auth.models';

/** Dirección base de la API. La app móvil debe proveer la URL completa. */
export const API_URL = new InjectionToken<string>('API_URL', {
  providedIn: 'root',
  factory: () => '/api',
});

const KEY = 'inventia.session';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  readonly apiUrl = inject(API_URL);
  private refreshing?: Observable<Session>;

  /** Se lee siempre del almacenamiento: otra pestaña puede haber renovado. */
  session(): Session | null {
    const raw = sessionStorage.getItem(KEY) ?? localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  }

  login(username: string, password: string, remember: boolean) {
    return this.http
      .post<Session>(`${this.apiUrl}/auth/login`, { username, password })
      .pipe(tap((session) => this.save(session, remember)));
  }

  /** El token de renovación sirve una sola vez: las llamadas se comparten. */
  refresh(): Observable<Session> {
    const current = this.session();
    if (!current) {
      return throwError(() => new HttpErrorResponse({ status: 401 }));
    }
    const remember = localStorage.getItem(KEY) !== null;
    this.refreshing ??= this.http
      .post<Session>(`${this.apiUrl}/auth/refresh`, {
        refreshToken: current.refreshToken,
      })
      .pipe(
        tap((session) => this.save(session, remember)),
        finalize(() => (this.refreshing = undefined)),
        share(),
      );
    return this.refreshing;
  }

  me() {
    return this.http.get<Welcome>(`${this.apiUrl}/auth/me`);
  }

  /** Cierra la sesión local aunque la API no responda. */
  logout(): void {
    const current = this.session();
    this.clear();
    if (!current) return;
    this.http
      .post(`${this.apiUrl}/auth/logout`, {
        refreshToken: current.refreshToken,
      })
      .subscribe({ error: () => undefined });
  }

  clear(): void {
    sessionStorage.removeItem(KEY);
    localStorage.removeItem(KEY);
  }

  private save(session: Session, remember: boolean): void {
    this.clear();
    const storage = remember ? localStorage : sessionStorage;
    storage.setItem(KEY, JSON.stringify(session));
  }
}
