import { Component, computed, input } from '@angular/core';
import { MatCardModule } from '@angular/material/card';

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/**
 * Esqueleto de un listado: tarjetas con la misma forma que las reales (avatar,
 * nombre, datos, chip y botones) mientras llegan los datos.
 */
@Component({
  selector: 'app-skeleton-list',
  imports: [MatCardModule],
  template: `
    <span class="visually-hidden" role="status">Cargando…</span>
    <ul class="grid" aria-hidden="true">
      @for (i of items(); track i) {
        <li>
          <mat-card appearance="outlined">
            <mat-card-content class="item">
              <span class="skeleton avatar"></span>
              <div class="info">
                <span class="skeleton line title"></span>
                <span class="skeleton line w60"></span>
                <span class="skeleton line w80"></span>
                <span class="skeleton line w45"></span>
                <span class="skeleton chip"></span>
              </div>
              <div class="actions">
                <span class="skeleton button"></span>
                <span class="skeleton button"></span>
              </div>
            </mat-card-content>
          </mat-card>
        </li>
      }
    </ul>
  `,
  styles: `
    :host {
      display: block;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr));
      gap: 16px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    mat-card {
      height: 100%;
    }
    .item {
      display: flex;
      flex-wrap: wrap;
      gap: 16px;
    }
    .avatar {
      flex: none;
      width: 48px;
      height: 48px;
      border-radius: 50%;
    }
    .info {
      display: grid;
      flex: 1 1 0;
      gap: 10px;
      min-width: 0;
    }
    .line {
      height: 12px;
    }
    .title {
      width: 70%;
      height: 16px;
    }
    .w45 {
      width: 45%;
    }
    .w60 {
      width: 60%;
    }
    .w80 {
      width: 80%;
    }
    .chip {
      width: 64px;
      height: 20px;
      border-radius: 999px;
    }
    .actions {
      display: flex;
      flex-basis: 100%;
      gap: 12px;
    }
    .button {
      width: 104px;
      height: 44px;
      border-radius: 999px;
    }
  `,
})
export class SkeletonList {
  readonly count = input(6);
  protected readonly items = computed(() => range(this.count()));
}

/**
 * Esqueleto de una tarjeta de formulario o detalle: un título y `fields`
 * campos del alto de los reales, con un botón al final.
 */
@Component({
  selector: 'app-skeleton-card',
  imports: [MatCardModule],
  template: `
    <span class="visually-hidden" role="status">Cargando…</span>
    <mat-card appearance="outlined" aria-hidden="true">
      <mat-card-content class="body">
        @if (heading()) {
          <span class="skeleton heading"></span>
        }
        @for (i of rows(); track i) {
          <div class="field">
            <span class="skeleton label"></span>
            <span class="skeleton box"></span>
          </div>
        }
        @if (button()) {
          <span class="skeleton button"></span>
        }
      </mat-card-content>
    </mat-card>
  `,
  styles: `
    :host {
      display: block;
    }
    .body {
      display: grid;
      gap: 20px;
    }
    .heading {
      width: 40%;
      height: 18px;
    }
    .field {
      display: grid;
      gap: 8px;
    }
    .label {
      width: 25%;
      height: 10px;
    }
    .box {
      height: 44px;
      border-radius: 10px;
    }
    .button {
      width: 160px;
      height: 44px;
      border-radius: 999px;
    }
  `,
})
export class SkeletonCard {
  readonly fields = input(3);
  readonly heading = input(true);
  readonly button = input(true);
  protected readonly rows = computed(() => range(this.fields()));
}
