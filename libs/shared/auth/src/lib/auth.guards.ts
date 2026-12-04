import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

/** Solo con sesión; si no, envía al login. */
export const authGuard: CanActivateFn = () =>
  inject(AuthService).session() ? true : inject(Router).parseUrl('/login');

/** Solo sin sesión; si ya ingresó, envía al inicio. */
export const guestGuard: CanActivateFn = () =>
  inject(AuthService).session() ? inject(Router).parseUrl('/') : true;
