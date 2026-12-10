import { Route } from '@angular/router';
import {
  adminGuard,
  authGuard,
  guestGuard,
  platformAdminGuard,
} from '@org/auth';
import type { KeepAlive } from './shared/keep-alive';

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
        path: 'gestion-productos',
        title: 'Gestión de productos · Inventia',
        loadComponent: () =>
          import('./inventory/hub/product-hub').then((m) => m.ProductHub),
      },
      {
        path: 'productos',
        pathMatch: 'full',
        title: 'Productos · Inventia',
        // Se conserva al ir a lotes, edición o valor y volver (sin recargar).
        data: { keepAlive: { section: '/productos' } } satisfies KeepAlive,
        loadComponent: () =>
          import('./inventory/products/product-list').then(
            (m) => m.ProductList,
          ),
      },
      {
        path: 'productos/nuevo',
        title: 'Crear producto · Inventia',
        canActivate: [adminGuard],
        loadComponent: () =>
          import('./inventory/products/product-form').then(
            (m) => m.ProductForm,
          ),
      },
      {
        path: 'productos/:productId',
        pathMatch: 'full',
        title: 'Detalle del producto · Inventia',
        loadComponent: () =>
          import('./inventory/products/product-detail').then(
            (m) => m.ProductDetail,
          ),
      },
      {
        path: 'productos/:productId/editar',
        title: 'Modificar producto · Inventia',
        canActivate: [adminGuard],
        loadComponent: () =>
          import('./inventory/products/product-form').then(
            (m) => m.ProductForm,
          ),
      },
      {
        path: 'productos/:productId/valor',
        title: 'Valor de venta · Inventia',
        canActivate: [adminGuard],
        loadComponent: () =>
          import('./inventory/products/product-price').then(
            (m) => m.ProductPrice,
          ),
      },
      {
        path: 'inventario/ingreso',
        title: 'Ingreso de existencias · Inventia',
        canActivate: [adminGuard],
        loadComponent: () =>
          import('./inventory/intake/intake').then((m) => m.Intake),
      },
      {
        path: 'inventario/importar',
        title: 'Importar existencias · Inventia',
        canActivate: [adminGuard],
        loadComponent: () =>
          import('./inventory/imports/import-page').then((m) => m.ImportPage),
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
