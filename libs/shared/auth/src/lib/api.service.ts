import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, InjectionToken, inject, isDevMode } from '@angular/core';
import { Observable, defer, map, tap } from 'rxjs';
import { RequestOptions, requestContext } from './loading';

/** Dirección base de la API. La app móvil debe proveer la URL completa. */
export const API_URL = new InjectionToken<string>('API_URL', {
  providedIn: 'root',
  factory: () => '/api',
});

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

const SECRET_KEY = /password|pin|token/i;

/** Copia para la consola, con contraseñas, PIN y tokens ocultos. */
function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      SECRET_KEY.test(key) ? '***' : redact(item),
    ]),
  );
}

/**
 * Punto único para las consultas a la API. En desarrollo registra en la consola
 * cada petición y su respuesta.
 */
@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);
  readonly baseUrl = inject(API_URL);

  get<T>(path: string, options?: RequestOptions) {
    return this.request<T>('GET', path, undefined, options);
  }

  post<T>(path: string, body: unknown) {
    return this.request<T>('POST', path, body);
  }

  put<T>(path: string, body: unknown) {
    return this.request<T>('PUT', path, body);
  }

  patch<T>(path: string, body: unknown) {
    return this.request<T>('PATCH', path, body);
  }

  delete<T>(path: string) {
    return this.request<T>('DELETE', path);
  }

  private request<T>(
    method: Method,
    path: string,
    body?: unknown,
    options?: RequestOptions,
  ): Observable<T> {
    const url = `${this.baseUrl}${path}`;
    const label = `${method} ${url}`;
    // defer: se registra cuando la petición sale, no cuando se declara.
    return defer(() => {
      this.log(`[API] → ${label}`, body);
      return this.http.request<T>(method, url, {
        body,
        observe: 'response',
        context: requestContext(options),
      });
    }).pipe(
      tap({
        next: (response) =>
          this.log(`[API] ← ${response.status} ${label}`, response.body),
        error: (error: HttpErrorResponse) =>
          this.log(`[API] ✖ ${error.status} ${label}`, error.error),
      }),
      map((response) => response.body as T),
    );
  }

  private log(title: string, data?: unknown): void {
    if (!isDevMode()) return;
    if (data === undefined || data === null) console.log(title);
    else console.log(title, redact(data));
  }
}
