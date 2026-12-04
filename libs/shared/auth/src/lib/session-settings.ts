import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of, switchMap } from 'rxjs';
import { ApiService } from './api.service';
import type {
  GeneralSessionSettings,
  SessionSettings,
  UserSessionSettings,
} from './auth.models';
import { AuthService } from './auth.service';

export const IDLE_MINUTES = { min: 1, max: 120 };

const DEFAULTS: SessionSettings = { idleLogout: true, idleMinutes: 3 };
const URL = '/session-settings';

/**
 * Configuración de sesión. Se guarda en la API; la sesión conserva una copia
 * de la que se le aplica, para usarla sin esperar a la red.
 */
@Injectable({ providedIn: 'root' })
export class SessionSettingsService {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);

  /** La que se aplica ahora mismo a la sesión. */
  current(): SessionSettings {
    return this.auth.session()?.sessionSettings ?? DEFAULTS;
  }

  general() {
    return this.api.get<GeneralSessionSettings>(URL);
  }

  saveGeneral(settings: SessionSettings) {
    return this.api
      .put<SessionSettings>(URL, settings)
      .pipe(this.thenRefresh());
  }

  users() {
    return this.api.get<UserSessionSettings[]>(`${URL}/users`);
  }

  /** La misma para todos los usuarios del listado. */
  saveAllUsers(settings: SessionSettings) {
    return this.api.put<UserSessionSettings[]>(`${URL}/users`, settings);
  }

  resetAllUsers() {
    return this.api.delete<UserSessionSettings[]>(`${URL}/users`);
  }

  user(id: string) {
    return this.api.get<UserSessionSettings>(`${URL}/users/${id}`);
  }

  saveUser(id: string, settings: SessionSettings) {
    return this.api.put<UserSessionSettings>(`${URL}/users/${id}`, settings);
  }

  /** Vuelve a la configuración general. */
  resetUser(id: string) {
    return this.api.delete<UserSessionSettings>(`${URL}/users/${id}`);
  }

  /**
   * Tras guardar, pide la configuración que quedó aplicando a esta sesión. Si
   * falla, lo guardado sigue siendo válido y llegará más tarde.
   */
  private thenRefresh<T>() {
    return (saved: Observable<T>) =>
      saved.pipe(
        switchMap((value) =>
          this.auth.me().pipe(
            map(() => value),
            catchError(() => of(value)),
          ),
        ),
      );
  }
}
