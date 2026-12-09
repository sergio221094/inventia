import { Component, input, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';

/** Suspender pide confirmación; reactivar se aplica de inmediato. */
@Component({
  selector: 'app-suspend-button',
  imports: [MatButtonModule],
  template: `
    @if (asking()) {
      <div role="group" aria-label="Confirmar suspensión">
        <p>
          <strong>{{ warning() }}</strong>
        </p>
        <button
          matButton="filled"
          type="button"
          [disabled]="busy()"
          (click)="asking.set(false); changed.emit(true)"
        >
          Confirmar
        </button>
        <button
          matButton="outlined"
          type="button"
          class="cancel"
          (click)="asking.set(false)"
        >
          Cancelar
        </button>
      </div>
    } @else {
      <button
        matButton="outlined"
        type="button"
        [class.btn-danger]="!suspended()"
        [class.btn-success]="suspended()"
        [disabled]="busy()"
        [attr.aria-label]="(suspended() ? 'Reactivar ' : 'Suspender ') + name()"
        (click)="suspended() ? changed.emit(false) : asking.set(true)"
      >
        <!-- El ícono va fuera de @if: así Material lo coloca junto al texto,
             centrado, y no dentro de la etiqueta. -->
        <svg
          matButtonIcon
          viewBox="0 0 24 24"
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="9" />
          @if (suspended()) {
            <path d="m10 8.5 5 3.5-5 3.5Z" />
          } @else {
            <path d="M10 9v6M14 9v6" />
          }
        </svg>
        {{ suspended() ? 'Reactivar' : 'Suspender' }}
      </button>
    }
  `,
  styles: `
    :host {
      display: contents;
    }

    div {
      display: flex;
      flex-basis: 100%;
      flex-wrap: wrap;
      justify-content: flex-start;
      gap: 12px;
      padding: 16px;
      border: 1px solid #fde68a;
      border-radius: 12px;
      background: var(--inv-warning-soft);
      color: var(--inv-warning-strong);
      text-align: left;
    }

    // Fondo propio: el botón outline transparente se confunde con el ámbar.
    .cancel {
      --mat-button-outlined-outline-color: #cbd5e1;
      --mat-button-outlined-label-text-color: #1e293b;

      background: #fff;
    }

    p {
      flex-basis: 100%;
      margin: 0;
    }
  `,
})
export class SuspendButton {
  readonly name = input.required<string>();
  readonly warning = input.required<string>();
  readonly suspended = input.required<boolean>();
  readonly busy = input(false);
  /** Estado pedido: true para suspender. */
  readonly changed = output<boolean>();

  protected readonly asking = signal(false);
}
