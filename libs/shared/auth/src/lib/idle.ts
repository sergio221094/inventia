import {
  DestroyRef,
  EnvironmentProviders,
  Injectable,
  inject,
  provideAppInitializer,
} from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from './auth.service';
import { SessionSettingsService } from './session-settings';

const ACTIVITY = [
  'pointerdown',
  'pointermove',
  'keydown',
  'wheel',
  'scroll',
  'touchstart',
];

@Injectable({ providedIn: 'root' })
export class IdleService {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly settings = inject(SessionSettingsService);
  private readonly destroyRef = inject(DestroyRef);

  start(): void {
    const options = { capture: true, passive: true };
    const activity = () => {
      // Primero se revisa: moverse tras vencer el plazo no revive la sesión.
      if (!this.check()) return;
      const last = this.auth.lastActivity();
      if (last === null || Date.now() - last >= 1000) this.auth.markActivity();
    };
    const check = () => this.check();

    ACTIVITY.forEach((e) => document.addEventListener(e, activity, options));
    document.addEventListener('visibilitychange', check);
    // Se compara contra la hora real: el navegador frena los temporizadores de
    // las pestañas en segundo plano y los detiene si el equipo se suspende.
    const timer = setInterval(check, 1000);

    this.destroyRef.onDestroy(() => {
      ACTIVITY.forEach((e) =>
        document.removeEventListener(e, activity, options),
      );
      document.removeEventListener('visibilitychange', check);
      clearInterval(timer);
    });
    this.check();
  }

  /** Devuelve si hay una sesión vigente; si venció, la cierra. */
  private check(): boolean {
    if (this.auth.session()) {
      const last = this.auth.lastActivity();
      if (last === null) {
        this.auth.markActivity();
        return true;
      }
      const { idleLogout, idleMinutes } = this.settings.current();
      if (!idleLogout || Date.now() - last < idleMinutes * 60_000) return true;
      this.auth.expire();
    }
    // Antes de la primera navegación deciden los guardas de las rutas.
    // Después, también saca a las pestañas cuya sesión se cerró en otra.
    if (this.router.navigated && !this.router.url.startsWith('/login')) {
      void this.router.navigateByUrl('/login');
    }
    return false;
  }
}

/** Activa el cierre de sesión por inactividad. */
export function provideIdleLogout(): EnvironmentProviders {
  return provideAppInitializer(() => inject(IdleService).start());
}
