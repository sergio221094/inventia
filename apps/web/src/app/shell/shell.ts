import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatListModule } from '@angular/material/list';
import { MatSidenavModule } from '@angular/material/sidenav';
import { MatToolbarModule } from '@angular/material/toolbar';
import {
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import { AuthService, isAdmin } from '@org/auth';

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

  protected logout(): void {
    this.auth.logout();
    void this.router.navigateByUrl('/login');
  }
}
