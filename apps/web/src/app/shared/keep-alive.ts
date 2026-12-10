import {
  EnvironmentProviders,
  Injectable,
  inject,
  makeEnvironmentProviders,
  provideEnvironmentInitializer,
} from '@angular/core';
import {
  ActivatedRouteSnapshot,
  BaseRouteReuseStrategy,
  DetachedRouteHandle,
  NavigationEnd,
  Router,
  RouteReuseStrategy,
} from '@angular/router';
import { filter } from 'rxjs';

/**
 * Datos de ruta para conservar una pantalla en memoria mientras se navega
 * dentro de su sección: al volver se muestra tal como quedó (filtros, lo
 * cargado y el desplazamiento) sin consultar de nuevo. Al salir de la sección
 * se descarta.
 */
export interface KeepAlive {
  keepAlive: {
    /** Prefijo de URL de la sección; fuera de ella la pantalla se destruye. */
    section: string;
  };
}

interface Stored {
  handle: DetachedRouteHandle;
  section: string;
  scrollY: number;
}

@Injectable({ providedIn: 'root' })
export class KeepAliveStrategy extends BaseRouteReuseStrategy {
  private readonly stored = new Map<string, Stored>();
  /** Desplazamiento a restaurar cuando termine la navegación que la trajo de vuelta. */
  pendingScroll: number | null = null;

  override shouldDetach(route: ActivatedRouteSnapshot): boolean {
    return !!keepAlive(route);
  }

  override store(
    route: ActivatedRouteSnapshot,
    handle: DetachedRouteHandle | null,
  ): void {
    const config = keepAlive(route);
    const key = keyOf(route);
    if (!config || !key) return;
    if (!handle) {
      this.stored.delete(key);
      return;
    }
    this.stored.set(key, {
      handle,
      section: config.section,
      scrollY: window.scrollY,
    });
  }

  override shouldAttach(route: ActivatedRouteSnapshot): boolean {
    const key = keyOf(route);
    return !!keepAlive(route) && !!key && this.stored.has(key);
  }

  override retrieve(route: ActivatedRouteSnapshot): DetachedRouteHandle | null {
    const key = keyOf(route);
    const entry = key && keepAlive(route) ? this.stored.get(key) : undefined;
    if (!entry) return null;
    this.pendingScroll = entry.scrollY;
    return entry.handle;
  }

  /** Destruye las pantallas guardadas cuya sección no contiene `url`. */
  releaseOutside(url: string): void {
    for (const [key, entry] of this.stored) {
      if (url === entry.section || url.startsWith(`${entry.section}/`))
        continue;
      if (url.startsWith(`${entry.section}?`)) continue;
      destroy(entry.handle);
      this.stored.delete(key);
    }
  }
}

/** Registra la estrategia y la limpieza al salir de cada sección. */
export function provideKeepAlive(): EnvironmentProviders {
  return makeEnvironmentProviders([
    { provide: RouteReuseStrategy, useExisting: KeepAliveStrategy },
    provideEnvironmentInitializer(() => {
      const strategy = inject(KeepAliveStrategy);
      inject(Router)
        .events.pipe(filter((e) => e instanceof NavigationEnd))
        .subscribe((event) => {
          strategy.releaseOutside(event.urlAfterRedirects);
          const scroll = strategy.pendingScroll;
          strategy.pendingScroll = null;
          // Tras pintar la pantalla recuperada, vuelve a donde estaba.
          if (scroll !== null)
            requestAnimationFrame(() => window.scrollTo(0, scroll));
        });
    }),
  ]);
}

function keepAlive(route: ActivatedRouteSnapshot) {
  return (route.data as Partial<KeepAlive>).keepAlive;
}

/** Ruta completa del patrón (sin parámetros): identifica la pantalla. */
function keyOf(route: ActivatedRouteSnapshot): string | null {
  const parts = route.pathFromRoot
    .map((r) => r.routeConfig?.path)
    .filter((p): p is string => !!p);
  return parts.length ? parts.join('/') : null;
}

function destroy(handle: DetachedRouteHandle): void {
  // El handle es opaco; Angular guarda en él la referencia al componente.
  (handle as { componentRef?: { destroy(): void } }).componentRef?.destroy();
}
