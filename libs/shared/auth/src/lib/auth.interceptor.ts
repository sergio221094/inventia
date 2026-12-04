import {
  HttpErrorResponse,
  HttpInterceptorFn,
  HttpRequest,
} from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, switchMap, throwError } from 'rxjs';
import { AuthService } from './auth.service';

const withToken = (request: HttpRequest<unknown>, token: string) =>
  request.clone({ setHeaders: { Authorization: `Bearer ${token}` } });

/** Adjunta el token de acceso y lo renueva una vez si ya venció. */
export const authInterceptor: HttpInterceptorFn = (request, next) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const session = auth.session();
  const isPublic = /\/auth\/(login|refresh|logout)/.test(request.url);

  if (!session || isPublic || !request.url.startsWith(auth.apiUrl)) {
    return next(request);
  }

  return next(withToken(request, session.accessToken)).pipe(
    catchError((error: HttpErrorResponse) => {
      if (error.status !== 401) return throwError(() => error);
      return auth.refresh().pipe(
        catchError((refreshError: HttpErrorResponse) => {
          // Una caída de red no debe cerrar la sesión.
          if (refreshError.status === 401 || refreshError.status === 403) {
            auth.clear();
            void router.navigateByUrl('/login');
          }
          return throwError(() => refreshError);
        }),
        switchMap((renewed) => next(withToken(request, renewed.accessToken))),
      );
    }),
  );
};
