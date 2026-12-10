import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';

export interface ImageViewerData {
  src: string;
  name: string;
}

/** Imagen del producto en grande (512 px), con su nombre. Se cierra con Esc. */
@Component({
  selector: 'app-image-viewer',
  imports: [MatButtonModule, MatDialogModule],
  template: `
    <figure>
      <img [src]="data.src" [alt]="data.name" width="512" height="512" />
      <figcaption>{{ data.name }}</figcaption>
    </figure>
    <button
      matIconButton
      class="close"
      type="button"
      mat-dialog-close
      aria-label="Cerrar"
    >
      <svg
        viewBox="0 0 24 24"
        width="22"
        height="22"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        aria-hidden="true"
      >
        <path d="M6 6l12 12M18 6 6 18" />
      </svg>
    </button>
  `,
  styles: `
    :host {
      position: relative;
      display: block;
    }
    figure {
      margin: 0;
      padding: 16px;
    }
    img {
      display: block;
      width: min(512px, calc(100vw - 64px), calc(100vh - 140px));
      height: auto;
      aspect-ratio: 1;
      border-radius: 12px;
      background: #f8fafc;
      object-fit: contain;
    }
    figcaption {
      margin-top: 12px;
      color: #0f172a;
      font-weight: 600;
      text-align: center;
    }
    .close {
      position: absolute;
      top: 24px;
      right: 24px;
      background: rgb(255 255 255 / 0.9);
      color: #0f172a;
      box-shadow: 0 1px 4px rgb(15 23 42 / 0.2);
    }
  `,
})
export class ImageViewer {
  protected readonly data = inject<ImageViewerData>(MAT_DIALOG_DATA);
}
