import {
  HttpContext,
  HttpContextToken,
  HttpInterceptorFn,
} from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { finalize } from 'rxjs';

/**
 * Marca una petición como silenciosa: no muestra la pantalla de carga. Para
 * búsquedas mientras se escribe (bloquear la pantalla cortaría la escritura)
 * y tareas de fondo; esas pantallas muestran su propio esqueleto.
 */
export const SILENT_REQUEST = new HttpContextToken<boolean>(() => false);

export interface RequestOptions {
  /** No mostrar la pantalla de carga global. */
  silent?: boolean;
}

export const requestContext = (options?: RequestOptions) =>
  new HttpContext().set(SILENT_REQUEST, !!options?.silent);

/** Espera antes de mostrarla: lo rápido no alcanza a parpadear. */
export const LOADING_SHOW_DELAY_MS = 250;
/** Tiempo mínimo visible una vez aparece, para que no destelle. */
export const LOADING_MIN_VISIBLE_MS = 400;

/**
 * Peticiones en curso a la API. La pantalla de carga se muestra si alguna
 * tarda más de `LOADING_SHOW_DELAY_MS` y se oculta cuando terminan todas
 * (tras al menos `LOADING_MIN_VISIBLE_MS`).
 */
@Injectable({ providedIn: 'root' })
export class LoadingService {
  private readonly pending = signal(0);
  private readonly shown = signal(false);
  private showTimer: ReturnType<typeof setTimeout> | undefined;
  private hideTimer: ReturnType<typeof setTimeout> | undefined;
  private shownAt = 0;

  /** Hay peticiones en curso (aunque la pantalla aún no se vea). */
  readonly busy = computed(() => this.pending() > 0);
  /** La pantalla de carga está visible. */
  readonly visible = this.shown.asReadonly();

  start(): void {
    this.pending.update((n) => n + 1);
    clearTimeout(this.hideTimer);
    if (this.shown() || this.showTimer) return;
    this.showTimer = setTimeout(() => {
      this.showTimer = undefined;
      if (this.pending() > 0) {
        this.shownAt = Date.now();
        this.shown.set(true);
      }
    }, LOADING_SHOW_DELAY_MS);
  }

  stop(): void {
    this.pending.update((n) => Math.max(0, n - 1));
    if (this.pending() > 0) return;
    clearTimeout(this.showTimer);
    this.showTimer = undefined;
    if (!this.shown()) return;
    const wait = Math.max(
      0,
      LOADING_MIN_VISIBLE_MS - (Date.now() - this.shownAt),
    );
    this.hideTimer = setTimeout(() => {
      if (this.pending() === 0) this.shown.set(false);
    }, wait);
  }
}

/** Cuenta cada petición (salvo las silenciosas) mientras está en curso. */
export const loadingInterceptor: HttpInterceptorFn = (request, next) => {
  // La renovación del token ocurre dentro de otra petición que ya se cuenta.
  if (
    request.context.get(SILENT_REQUEST) ||
    /\/auth\/refresh/.test(request.url)
  ) {
    return next(request);
  }
  const loading = inject(LoadingService);
  loading.start();
  return next(request).pipe(finalize(() => loading.stop()));
};
