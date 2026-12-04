import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { isAdmin } from './auth.models';
import { AuthService } from './auth.service';

/** Solo con sesión; si no, envía al login. */
export const authGuard: CanActivateFn = () =>
  inject(AuthService).session() ? true : inject(Router).parseUrl('/login');

/** Solo sin sesión; si ya ingresó, envía al inicio. */
export const guestGuard: CanActivateFn = () =>
  inject(AuthService).session() ? inject(Router).parseUrl('/') : true;

/** Solo administradores; los vendedores vuelven al inicio. */
export const adminGuard: CanActivateFn = () =>
  isAdmin(inject(AuthService).session()?.user.role)
    ? true
    : inject(Router).parseUrl('/');

/** Solo el administrador global; los demás vuelven al inicio. */
export const platformAdminGuard: CanActivateFn = () =>
  inject(AuthService).session()?.user.role === 'platform_admin'
    ? true
    : inject(Router).parseUrl('/');
