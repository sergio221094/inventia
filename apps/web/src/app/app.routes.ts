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
    path: '',
    canActivate: [authGuard],
    loadComponent: () => import('./shell/shell').then((m) => m.Shell),
    children: [
      {
        path: '',
        pathMatch: 'full',
        title: 'Inicio · Inventia',
        loadComponent: () => import('./home/home').then((m) => m.Home),
      },
      {
        path: 'usuarios',
        pathMatch: 'full',
        title: 'Gestión de usuarios · Inventia',
        canActivate: [adminGuard],
        loadComponent: () =>
          import('./users/user-list').then((m) => m.UserList),
      },
      {
        path: 'usuarios/nuevo',
        title: 'Crear usuario · Inventia',
        canActivate: [adminGuard],
        loadComponent: () =>
          import('./users/create-user').then((m) => m.CreateUser),
      },
      {
        path: 'usuarios/:userId',
        title: 'Modificar usuario · Inventia',
        canActivate: [adminGuard],
        loadComponent: () =>
          import('./users/edit-user').then((m) => m.EditUser),
      },
      {
        path: 'usuarios/:userId/contrasena',
        title: 'Restablecer contraseña · Inventia',
        canActivate: [adminGuard],
        loadComponent: () =>
          import('./users/reset-password').then((m) => m.ResetPassword),
      },
      {
        path: 'comercios',
        pathMatch: 'full',
        title: 'Gestión de comercios · Inventia',
        canActivate: [platformAdminGuard],
        loadComponent: () =>
          import('./tenants/tenant-management').then((m) => m.TenantManagement),
      },
      {
        path: 'comercios/listado',
        title: 'Comercios · Inventia',
        canActivate: [platformAdminGuard],
        loadComponent: () =>
          import('./tenants/tenant-list').then((m) => m.TenantList),
      },
      {
        path: 'comercios/puntos-de-venta',
        pathMatch: 'full',
        title: 'Puntos de venta · Inventia',
        canActivate: [platformAdminGuard],
        loadComponent: () =>
          import('./points-of-sale/point-of-sale-list').then(
            (m) => m.PointOfSaleList,
          ),
      },
      {
        path: 'comercios/listado/:tenantId',
        title: 'Modificar comercio · Inventia',
        canActivate: [platformAdminGuard],
        loadComponent: () =>
          import('./tenants/edit-tenant').then((m) => m.EditTenant),
      },
      {
        path: 'comercios/nuevo',
        title: 'Crear comercio · Inventia',
        canActivate: [platformAdminGuard],
        loadComponent: () =>
          import('./tenants/create-tenant').then((m) => m.CreateTenant),
      },
      {
        path: 'comercios/puntos-de-venta/nuevo',
        title: 'Crear punto de venta · Inventia',
        canActivate: [platformAdminGuard],
        loadComponent: () =>
          import('./points-of-sale/create-point-of-sale').then(
            (m) => m.CreatePointOfSale,
          ),
      },
      // Después de "nuevo", para que no lo tome como identificador.
      {
        path: 'comercios/puntos-de-venta/:pointId',
        title: 'Modificar punto de venta · Inventia',
        canActivate: [platformAdminGuard],
        loadComponent: () =>
          import('./points-of-sale/edit-point-of-sale').then(
            (m) => m.EditPointOfSale,
          ),
      },
      {
        path: 'configuraciones/usuarios',
        title: 'Configuración por usuario · Inventia',
        canActivate: [adminGuard],
        loadComponent: () =>
          import('./settings/settings-users').then((m) => m.SettingsUsers),
      },
      {
        path: 'configuraciones/usuarios/:userId',
        title: 'Configurar usuario · Inventia',
        canActivate: [adminGuard],
        loadComponent: () =>
          import('./settings/settings-user').then((m) => m.SettingsUser),
      },
      {
        path: 'configuraciones',
        pathMatch: 'full',
        title: 'Configuraciones · Inventia',
        canActivate: [adminGuard],
        loadComponent: () =>
          import('./settings/settings').then((m) => m.Settings),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
