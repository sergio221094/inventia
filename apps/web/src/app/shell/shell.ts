import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatListModule } from '@angular/material/list';
import { MatSidenavModule } from '@angular/material/sidenav';
import { MatToolbarModule } from '@angular/material/toolbar';
import {
  NavigationEnd,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import { AuthService, isAdmin } from '@org/auth';
import { filter, map } from 'rxjs';

/** Marco de las pantallas con sesión: barra superior y menú lateral. */
@Component({
  selector: 'app-shell',
  imports: [
    MatButtonModule,
    MatListModule,
    MatSidenavModule,
    MatToolbarModule,
    RouterLink,
    RouterLinkActive,
    RouterOutlet,
  ],
  templateUrl: './shell.html',
  styleUrl: './shell.scss',
})
export class Shell {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  /** Hoy el menú solo tiene opciones de administración. */
  protected readonly showMenu = isAdmin(this.auth.session()?.user.role);
  protected readonly isPlatformAdmin =
    this.auth.session()?.user.role === 'platform_admin';

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  /** Productos, ingreso e importación cuelgan de una sola opción del menú. */
  protected readonly inProducts = computed(() =>
    /^\/(gestion-productos|productos|inventario)(\/|\?|$)/.test(this.url()),
  );

  protected logout(): void {
    this.auth.logout();
    void this.router.navigateByUrl('/login');
  }
}
