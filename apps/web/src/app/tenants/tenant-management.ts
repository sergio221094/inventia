import { Component } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-tenant-management',
  imports: [MatButtonModule, MatCardModule, RouterLink],
  template: `
    <a class="back-link" routerLink="/">← Volver al inicio</a>
    <h1>Gestión de comercios</h1>

    <mat-card appearance="outlined">
      <mat-card-content>
        <p>¿Qué quieres gestionar?</p>
        <div class="actions">
          <a matButton="filled" routerLink="/comercios/listado">Comercios</a>
          <a matButton="filled" routerLink="/comercios/puntos-de-venta">
            Puntos de venta
          </a>
        </div>
      </mat-card-content>
    </mat-card>
  `,
  styleUrl: '../users/users.scss',
})
export class TenantManagement {}
