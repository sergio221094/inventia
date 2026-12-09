import { Component, ElementRef, input, model, viewChild } from '@angular/core';

/**
 * Cuadro de búsqueda para el panel de un `mat-select`. Se coloca dentro del
 * select, antes de las opciones, y queda fijo arriba al desplazarse.
 *
 *   <mat-select (openedChange)="$event ? search.focus() : query.set('')">
 *     <app-select-search #search [(query)]="query" />
 *     @for (…) { <mat-option …> }
 *   </mat-select>
 *
 * El filtrado lo hace quien lo usa; esto solo captura el texto.
 */
@Component({
  selector: 'app-select-search',
  template: `
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      aria-hidden="true"
    >
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
    <input
      #box
      type="search"
      autocomplete="off"
      [placeholder]="placeholder()"
      [attr.aria-label]="placeholder()"
      [value]="query()"
      (input)="query.set(box.value)"
      (keydown)="onKeydown($event)"
    />
  `,
  styles: `
    :host {
      position: sticky;
      top: 0;
      z-index: 1;
      display: flex;
      align-items: center;
      gap: 8px;
      margin-top: -8px;
      padding: 12px 16px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      background: #fff;
      color: var(--mat-sys-on-surface-variant);
    }

    input {
      flex: 1;
      min-width: 0;
      border: 0;
      outline: 0;
      background: transparent;
      color: var(--mat-sys-on-surface);
      font: inherit;
    }

    input::placeholder {
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class SelectSearch {
  readonly query = model('');
  readonly placeholder = input('Buscar…');
  private readonly box =
    viewChild.required<ElementRef<HTMLInputElement>>('box');

  focus(): void {
    this.box().nativeElement.focus();
  }

  /**
   * El select reacciona a las teclas (escribir salta a una opción, espacio
   * selecciona). Aquí no: solo las flechas, Escape, Tab y Enter siguen su curso.
   */
  protected onKeydown(event: KeyboardEvent): void {
    if (
      !['ArrowUp', 'ArrowDown', 'Escape', 'Tab', 'Enter'].includes(event.key)
    ) {
      event.stopPropagation();
    }
  }
}
