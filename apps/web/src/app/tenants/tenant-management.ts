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
    <p class="lead">¿Qué quieres gestionar?</p>

    <div class="options">
      <mat-card appearance="outlined">
        <mat-card-content>
          <svg
            class="icon"
            viewBox="0 0 64 64"
            width="56"
            height="56"
            fill="none"
            stroke="#1e3a8a"
            stroke-width="2.5"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M8 24 12 8h40l4 16Z" fill="#a5b4fc" />
            <path
              d="M8 24c0 4 3.5 6 6.7 6S21.3 28 21.3 24c0 4 3.5 6 5.4 6s5.4-2 5.4-6c0 4 3.5 6 5.4 6s5.4-2 5.4-6c0 4 3.5 6 6.7 6S56 28 56 24"
              fill="#6366f1"
            />
            <path d="M12 30v26h40V30" fill="#dbeafe" />
            <rect x="17" y="36" width="14" height="10" rx="1.5" fill="#93c5fd" />
            <rect x="37" y="36" width="10" height="20" rx="1.5" fill="#60a5fa" />
          </svg>
          <h2>Comercios</h2>
          <p class="muted">
            Gestiona tus tiendas, datos principales, configuraciones y
            sucursales generales.
          </p>
          <div class="cta">
            <a
              matButton="filled"
              routerLink="/comercios/listado"
              aria-label="Entrar a comercios"
            >
              Entrar
            </a>
          </div>
        </mat-card-content>
      </mat-card>

      <mat-card appearance="outlined">
        <mat-card-content>
          <svg
            class="icon"
            viewBox="0 0 64 64"
            width="56"
            height="56"
            fill="none"
            stroke="#155e75"
            stroke-width="2.5"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <rect x="34" y="6" width="18" height="10" rx="2" fill="#38bdf8" />
            <path d="M43 16v6" />
            <rect x="12" y="10" width="14" height="20" rx="1.5" fill="#e0f2fe" />
            <path d="M16 16h6M16 21h6" />
            <path d="M8 36 14 24h38l4 12Z" fill="#bae6fd" />
            <rect x="8" y="36" width="48" height="20" rx="3" fill="#7dd3fc" />
            <path d="M36 42h4M42 42h4M48 42h4M36 47h4M42 47h4M48 47h4" />
            <path d="M14 48h14" />
          </svg>
          <h2>Puntos de venta</h2>
          <p class="muted">
            Configura cajas, terminales, ubicaciones de cobro y puntos de
            atención.
          </p>
          <div class="cta">
            <a
              matButton="filled"
              routerLink="/comercios/puntos-de-venta"
              aria-label="Entrar a puntos de venta"
            >
              Entrar
            </a>
          </div>
        </mat-card-content>
      </mat-card>
    </div>
  `,
  styleUrl: './tenant-management.scss',
})
export class TenantManagement {}
