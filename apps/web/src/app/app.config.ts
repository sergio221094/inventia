import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  ApplicationConfig,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import {
  authInterceptor,
  loadingInterceptor,
  provideIdleLogout,
} from '@org/auth';
import { appRoutes } from './app.routes';
import { provideSpanishDates } from './shared/dates';
import { provideKeepAlive } from './shared/keep-alive';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(appRoutes, withComponentInputBinding()),
    // Pantallas que se conservan al volver (p. ej. el listado de productos).
    provideKeepAlive(),
    provideHttpClient(withInterceptors([loadingInterceptor, authInterceptor])),
    provideIdleLogout(),
    // Selector de fecha de Material en español (dd/mm/aaaa).
    ...provideSpanishDates(),
  ],
};
