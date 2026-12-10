import {
  Component,
  DestroyRef,
  ElementRef,
  computed,
  inject,
  input,
  model,
  signal,
  viewChild,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { CropDialog, CropData } from './crop-dialog';
import { ImageOffIcon } from './image-off-icon';
import {
  ACCEPTED_TYPES,
  ImageFileError,
  PreparedImage,
  SquareCrop,
  centeredCrop,
  isSquare,
  loadImage,
  prepareImage,
} from './image-file';

/** Cambio pendiente de guardar: nueva imagen, quitarla o ninguno (null). */
export type ImageChange =
  | { kind: 'set'; image: PreparedImage }
  | { kind: 'remove' }
  | null;

/**
 * Imagen del producto en el formulario. Al hacer clic se elige un archivo; si
 * no es cuadrado se abre el recorte. El archivo se prepara aquí (512 y 128 px,
 * comprimidos) y queda como cambio pendiente: el formulario lo sube al guardar.
 */
@Component({
  selector: 'app-image-field',
  imports: [ImageOffIcon, MatButtonModule],
  template: `
    <div class="field">
      <button
        type="button"
        class="tile"
        [class.tile--empty]="!shown()"
        [class.tile--off]="broken()"
        [disabled]="busy()"
        [attr.aria-label]="shown() ? 'Cambiar imagen' : 'Agregar imagen'"
        (click)="pick()"
      >
        @if (broken()) {
          <span class="off">
            <app-image-off-icon [size]="32" />
          </span>
          <span class="off">Imagen no disponible</span>
          <span class="overlay" aria-hidden="true">Cambiar</span>
        } @else if (shown(); as src) {
          <img
            [src]="src"
            alt=""
            width="120"
            height="120"
            (error)="brokenSrc.set(src)"
          />
          <span class="overlay" aria-hidden="true">Cambiar</span>
        } @else {
          <svg
            viewBox="0 0 24 24"
            width="32"
            height="32"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <rect x="3" y="3" width="18" height="18" rx="3" />
            <circle cx="9" cy="9" r="2" />
            <path d="m21 15-5-5L5 21" />
          </svg>
          <span>{{ busy() ? 'Procesando…' : 'Agregar imagen' }}</span>
        }
      </button>
      <div class="text">
        <span class="label">Imagen del producto (opcional)</span>
        <span class="hint">
          JPG, PNG o WebP. Se recorta cuadrada y se optimiza automáticamente.
        </span>
        @if (shown()) {
          <button
            matButton="outlined"
            class="btn-danger"
            type="button"
            [disabled]="busy()"
            (click)="remove()"
          >
            Quitar imagen
          </button>
        }
      </div>
      <input
        #file
        type="file"
        hidden
        [accept]="accept"
        (change)="chosen($event)"
      />
    </div>
    @if (error()) {
      <p class="banner banner--error" role="alert">{{ error() }}</p>
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: 12px;
    }
    .field {
      display: flex;
      align-items: center;
      gap: 20px;
    }
    .tile {
      position: relative;
      display: grid;
      flex: none;
      place-items: center;
      align-content: center;
      gap: 6px;
      width: 120px;
      height: 120px;
      padding: 0;
      overflow: hidden;
      border: 1px solid #cbd5e1;
      border-radius: 16px;
      background: #fff;
      color: #1d4ed8;
      font: inherit;
      font-size: 0.8rem;
      font-weight: 500;
      cursor: pointer;

      &--off {
        background: #f1f5f9;
      }
      &--empty {
        border: 2px dashed #cbd5e1;
        background: #eff6ff;
      }
      &:hover,
      &:focus-visible {
        border-color: var(--mat-sys-primary);
        outline: none;
      }
      &:focus-visible {
        box-shadow: 0 0 0 3px rgb(37 99 235 / 0.25);
      }
      &:disabled {
        cursor: progress;
        opacity: 0.7;
      }
      img {
        width: 100%;
        height: 100%;
        object-fit: cover;
      }
    }
    .off {
      color: #64748b;
      text-align: center;
    }
    .overlay {
      position: absolute;
      inset: auto 0 0;
      padding: 6px;
      background: rgb(15 23 42 / 0.6);
      color: #fff;
      opacity: 0;
      transition: opacity 0.15s;
    }
    .tile:hover .overlay,
    .tile:focus-visible .overlay {
      opacity: 1;
    }
    .text {
      display: grid;
      justify-items: start;
      gap: 6px;
    }
    .label {
      color: #0f172a;
      font-weight: 500;
    }
    .hint {
      color: #64748b;
      font-size: 0.85rem;
    }
    .banner {
      margin: 0;
    }
    @media (max-width: 420px) {
      .field {
        flex-direction: column;
        align-items: flex-start;
      }
    }
  `,
})
export class ImageField {
  /** Imagen ya guardada (dirección completa); nula si no tiene. */
  readonly src = input<string | null>(null);
  /** Cambio pendiente; el formulario lo aplica al guardar. */
  readonly change = model<ImageChange>(null);

  private readonly dialog = inject(MatDialog);
  private readonly input =
    viewChild.required<ElementRef<HTMLInputElement>>('file');

  protected readonly accept = ACCEPTED_TYPES.join(',');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  /** Dirección que falló al cargar; al cambiar la imagen deja de aplicar. */
  protected readonly brokenSrc = signal<string | null>(null);
  protected readonly broken = computed(
    () => !!this.shown() && this.shown() === this.brokenSrc(),
  );

  /** Lo que se ve: la nueva imagen, ninguna si se quitó, o la guardada. */
  protected readonly shown = computed(() => {
    const change = this.change();
    if (change?.kind === 'set') return change.image.previewUrl;
    if (change?.kind === 'remove') return null;
    return this.src();
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => this.release());
  }

  protected pick(): void {
    this.input().nativeElement.click();
  }

  protected async chosen(event: Event): Promise<void> {
    const element = event.target as HTMLInputElement;
    const file = element.files?.[0];
    element.value = ''; // permite volver a elegir el mismo archivo
    if (!file) return;
    this.error.set(null);
    this.busy.set(true);
    let bitmap: ImageBitmap | null = null;
    try {
      bitmap = await loadImage(file);
      const crop = isSquare(bitmap.width, bitmap.height)
        ? centeredCrop(bitmap.width, bitmap.height)
        : await this.askCrop(bitmap);
      if (!crop) return; // canceló el recorte
      const image = await prepareImage(bitmap, crop);
      this.release();
      this.change.set({ kind: 'set', image });
    } catch (e) {
      this.error.set(
        e instanceof ImageFileError
          ? e.message
          : 'No pudimos procesar la imagen. Prueba con otra.',
      );
    } finally {
      bitmap?.close();
      this.busy.set(false);
    }
  }

  protected remove(): void {
    this.release();
    this.error.set(null);
    // Sin imagen guardada no hay nada que borrar en la API.
    this.change.set(this.src() ? { kind: 'remove' } : null);
  }

  private askCrop(image: ImageBitmap): Promise<SquareCrop | undefined> {
    const ref = this.dialog.open<CropDialog, CropData, SquareCrop>(CropDialog, {
      data: { image },
      width: '440px',
      maxWidth: 'calc(100vw - 32px)',
      autoFocus: '.viewport',
    });
    return firstValueFrom(ref.afterClosed());
  }

  /** Libera la vista previa en memoria de una imagen nueva. */
  private release(): void {
    const change = this.change();
    if (change?.kind === 'set') URL.revokeObjectURL(change.image.previewUrl);
  }
}
