import { DecimalPipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';

export interface NoMarginData {
  productName: string;
  unitCost: number;
  salePrice: number;
}

/** Elección del usuario al cerrar: revisar los costos o ir a cambiar el valor de venta. */
export type NoMarginChoice = 'review' | 'change-price';

/**
 * Aviso bloqueante: con estos costos el producto no deja ganancia (el costo por
 * unidad iguala o supera el valor de venta).
 */
@Component({
  selector: 'app-no-margin-dialog',
  imports: [DecimalPipe, MatButtonModule, MatDialogModule],
  template: `
    <div class="head">
      <span class="icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="24" height="24">
          <path d="M12 2 1 21h22L12 2Zm1 16h-2v-2h2v2Zm0-4h-2v-4h2v4Z" />
        </svg>
      </span>
      <h2 mat-dialog-title>No hay margen de ganancia</h2>
    </div>
    <mat-dialog-content>
      <p>
        Con estos costos, cada unidad de
        <strong>{{ data.productName }}</strong> cuesta
        {{ data.unitCost > data.salePrice ? 'más de' : 'lo mismo que' }} lo que
        se vende.
      </p>
      <dl class="figures">
        <div>
          <dt>Costo por unidad</dt>
          <dd class="bad">$ {{ data.unitCost | number: '1.0-2' }}</dd>
        </div>
        <div>
          <dt>Valor de venta</dt>
          <dd>$ {{ data.salePrice | number: '1.0-2' }}</dd>
        </div>
        <div>
          <dt>
            {{ data.unitCost > data.salePrice ? 'Pérdida' : 'Ganancia' }} por
            unidad
          </dt>
          <dd class="bad">
            $ {{ data.unitCost - data.salePrice | number: '1.0-2' }}
          </dd>
        </div>
      </dl>
      <p class="muted">
        El costo por unidad debe ser menor que el valor de venta. Revisa el
        costo del lote, los costos adicionales y la cantidad, o ajusta el valor
        de venta del producto.
      </p>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button
        matButton="outlined"
        type="button"
        (click)="close('change-price')"
      >
        Cambiar valor de venta
      </button>
      <button
        matButton="filled"
        type="button"
        cdkFocusInitial
        (click)="close('review')"
      >
        Revisar costos
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .head {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 20px 24px 0;
    }
    .head h2 {
      padding: 0;
      margin: 0;
    }
    .icon {
      display: grid;
      flex: none;
      place-items: center;
      width: 40px;
      height: 40px;
      border-radius: 50%;
      background: var(--inv-warning-soft);
      fill: var(--inv-warning-strong);
    }
    .figures {
      display: grid;
      gap: 8px;
      margin: 16px 0;
      padding: 12px 16px;
      border-radius: 12px;
      background: #f8fafc;

      div {
        display: flex;
        justify-content: space-between;
        gap: 16px;
      }
      dt {
        color: #64748b;
      }
      dd {
        margin: 0;
        font-weight: 600;
      }
    }
    .bad {
      color: var(--mat-sys-error);
    }
    .muted {
      margin: 0;
      color: #64748b;
      font-size: 0.9rem;
    }
    mat-dialog-actions {
      flex-wrap: wrap;
      gap: 8px;
      padding: 8px 24px 20px;
    }
  `,
})
export class NoMarginDialog {
  protected readonly data = inject<NoMarginData>(MAT_DIALOG_DATA);
  private readonly ref =
    inject<MatDialogRef<NoMarginDialog, NoMarginChoice>>(MatDialogRef);

  protected close(choice: NoMarginChoice): void {
    this.ref.close(choice);
  }
}
