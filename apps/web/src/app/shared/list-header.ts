import { Component, input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';

/** Título de un listado, con el botón de crear a la derecha. */
@Component({
  selector: 'app-list-header',
  imports: [MatButtonModule, RouterLink],
  template: `
    <h1>{{ heading() }}</h1>
    <a matButton="filled" [routerLink]="createLink()">
      <svg
        matButtonIcon
        viewBox="0 0 24 24"
        width="18"
        height="18"
        fill="none"
        stroke="currentColor"
        stroke-width="2.5"
        stroke-linecap="round"
        aria-hidden="true"
      >
        <path d="M12 5v14M5 12h14" />
      </svg>
      {{ createLabel() }}
    </a>
  `,
  styles: `
    :host {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }

    h1 {
      font-size: 1.5rem;
    }

    svg {
      margin-right: 6px;
    }
  `,
})
export class ListHeader {
  readonly heading = input.required<string>();
  readonly createLink = input.required<string>();
  readonly createLabel = input.required<string>();
}
