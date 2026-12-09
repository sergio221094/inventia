import { Route } from '@angular/router';
import {
  adminGuard,
  authGuard,
  guestGuard,
  platformAdminGuard,
} from '@org/auth';

export const appRoutes: Route[] = [
  {
    path: 'login',
    title: 'Iniciar sesión · Inventia',
    canActivate: [guestGuard],
    loadComponent: () => import('./login/login').then((m) => m.Login),
  },
  {
    path: 'comercios',
    pathMatch: 'full',
    title: 'Gestión de comercios · Inventia',
    canActivate: [authGuard, platformAdminGuard],
    loadComponent: () =>
      import('./tenants/tenant-management').then((m) => m.TenantManagement),
  },
  {
    path: 'comercios/listado',
    pathMatch: 'full',
    title: 'Comercios · Inventia',
    canActivate: [authGuard, platformAdminGuard],
    loadComponent: () =>
      import('./tenants/tenant-list').then((m) => m.TenantList),
  },
  {
    path: 'comercios/listado/nuevo',
    title: 'Crear comercio · Inventia',
    canActivate: [authGuard, platformAdminGuard],
    loadComponent: () =>
      import('./tenants/create-tenant').then((m) => m.CreateTenant),
  },
  {
    path: 'comercios/listado/:tenantId',
    title: 'Modificar comercio · Inventia',
    canActivate: [authGuard, platformAdminGuard],
    loadComponent: () =>
      import('./tenants/edit-tenant').then((m) => m.EditTenant),
  },
  {
    path: 'comercios/puntos-de-venta',
    pathMatch: 'full',
    title: 'Puntos de venta · Inventia',
    canActivate: [authGuard, platformAdminGuard],
    loadComponent: () =>
      import('./points-of-sale/point-of-sale-list').then(
        (m) => m.PointOfSaleList,
      ),
  },
  {
    path: 'comercios/puntos-de-venta/nuevo',
    title: 'Crear punto de venta · Inventia',
    canActivate: [authGuard, platformAdminGuard],
    loadComponent: () =>
      import('./points-of-sale/create-point-of-sale').then(
        (m) => m.CreatePointOfSale,
      ),
  },
  {
    path: 'comercios/puntos-de-venta/:pointId',
    title: 'Modificar punto de venta · Inventia',
    canActivate: [authGuard, platformAdminGuard],
    loadComponent: () =>
      import('./points-of-sale/edit-point-of-sale').then(
        (m) => m.EditPointOfSale,
      ),
  },
  {
    path: 'usuarios',
    pathMatch: 'full',
    title: 'Gestión de usuarios · Inventia',
    canActivate: [authGuard, adminGuard],
    loadComponent: () => import('./users/user-list').then((m) => m.UserList),
  },
  {
    path: 'usuarios/nuevo',
    title: 'Crear usuario · Inventia',
    canActivate: [authGuard, adminGuard],
    loadComponent: () =>
      import('./users/create-user').then((m) => m.CreateUser),
  },
  {
    path: 'usuarios/:userId',
    pathMatch: 'full',
    title: 'Modificar usuario · Inventia',
    canActivate: [authGuard, adminGuard],
    loadComponent: () => import('./users/edit-user').then((m) => m.EditUser),
  },
  {
    path: 'usuarios/:userId/contrasena',
    title: 'Restablecer contraseña · Inventia',
    canActivate: [authGuard, adminGuard],
    loadComponent: () =>
      import('./users/reset-password').then((m) => m.ResetPassword),
  },
  {
    path: 'inventario/ingreso',
    title: 'Ingreso de existencias · Inventia',
    canActivate: [authGuard, adminGuard],
    loadComponent: () => import('./inventory/intake').then((m) => m.Intake),
  },
  {
    path: 'configuracion',
    pathMatch: 'full',
    title: 'Configuración · Inventia',
    canActivate: [authGuard],
    loadComponent: () => import('./settings/settings').then((m) => m.Settings),
  },
  {
    path: 'configuracion/pin',
    title: 'PIN de acceso · Inventia',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./settings/pin-settings').then((m) => m.PinSettings),
  },
  {
    path: 'configuracion/sesion',
    pathMatch: 'full',
    title: 'Cierre de sesión · Inventia',
    canActivate: [authGuard, adminGuard],
    loadComponent: () =>
      import('./settings/session-settings').then((m) => m.SessionSettingsPage),
  },
  {
    path: 'configuracion/sesion/usuarios',
    pathMatch: 'full',
    title: 'Usuarios · Inventia',
    canActivate: [authGuard, adminGuard],
    loadComponent: () =>
      import('./settings/session-users').then((m) => m.SessionUsers),
  },
  {
    path: 'configuracion/sesion/usuarios/:userId',
    title: 'Configurar usuario · Inventia',
    canActivate: [authGuard, adminGuard],
    loadComponent: () =>
      import('./settings/session-user').then((m) => m.SessionUser),
  },
  {
    path: 'configuracion/sesion/todos',
    title: 'Cambio para todos · Inventia',
    canActivate: [authGuard, adminGuard],
    loadComponent: () =>
      import('./settings/session-all').then((m) => m.SessionAll),
  },
  {
    path: '',
    pathMatch: 'full',
    title: 'Inicio · Inventia',
    canActivate: [authGuard],
    loadComponent: () => import('./home/home').then((m) => m.Home),
  },
  { path: '**', redirectTo: '' },
];
