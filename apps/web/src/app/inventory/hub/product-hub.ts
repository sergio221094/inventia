import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { RouterLink } from '@angular/router';
import { AuthService, isAdmin } from '@org/auth';

/** Puerta de entrada de la gestión de productos e inventario. */
@Component({
  selector: 'app-product-hub',
  imports: [MatButtonModule, MatCardModule, RouterLink],
  templateUrl: './product-hub.html',
  styleUrl: './product-hub.scss',
  host: { class: 'page-wide' },
})
export class ProductHub {
  /** Los vendedores solo consultan el catálogo. */
  protected readonly isAdmin = isAdmin(
    inject(AuthService).session()?.user.role,
  );
}
