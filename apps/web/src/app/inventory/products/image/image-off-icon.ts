import { Component, input } from '@angular/core';

/** Ícono de «imagen no disponible»: el producto tiene imagen pero no cargó. */
@Component({
  selector: 'app-image-off-icon',
  template: `
    <svg
      viewBox="0 0 24 24"
      [attr.width]="size()"
      [attr.height]="size()"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M2 2l20 20" />
      <path d="M10.41 10.41a2 2 0 1 1-2.83-2.82" />
      <path d="M13.5 13.5 6 21" />
      <path d="m18 12 3 3" />
      <path
        d="M3.59 3.59A1.99 1.99 0 0 0 3 5v14a2 2 0 0 0 2 2h14c.55 0 1.05-.22 1.41-.59"
      />
      <path d="M21 15V5a2 2 0 0 0-2-2H9" />
    </svg>
  `,
  styles: `
    :host {
      display: inline-flex;
    }
  `,
})
export class ImageOffIcon {
  readonly size = input(24);
}
