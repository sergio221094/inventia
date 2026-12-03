import { Route } from '@angular/router';
import { authGuard, guestGuard } from '@org/auth';

export const appRoutes: Route[] = [
  {
    path: 'login',
    title: 'Iniciar sesión · InventiApp',
    canActivate: [guestGuard],
    loadComponent: () => import('./login/login').then((m) => m.Login),
  },
  {
    path: '',
    pathMatch: 'full',
    title: 'Inicio · InventiApp',
    canActivate: [authGuard],
    loadComponent: () => import('./home/home').then((m) => m.Home),
  },
  { path: '**', redirectTo: '' },
];
