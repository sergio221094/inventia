import {
  Component,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { MatSliderModule } from '@angular/material/slider';
import { SquareCrop } from './image-file';

export interface CropData {
  image: ImageBitmap;
}

const MAX_ZOOM = 4;
/** Resolución interna del lienzo de vista previa (se ve nítido en pantallas 2x). */
const VIEW = 640;

/**
 * Recorte cuadrado: la imagen se mueve arrastrando (o con las flechas) y se
 * acerca con el control deslizante, la rueda o + / −. Devuelve el cuadro en
 * píxeles de la imagen original; quien abre el diálogo genera los archivos.
 */
@Component({
  selector: 'app-crop-dialog',
  imports: [MatButtonModule, MatDialogModule, MatSliderModule],
  template: `
    <h2 mat-dialog-title>Recortar imagen</h2>
    <mat-dialog-content>
      <p class="muted">
        La imagen del producto es cuadrada. Arrástrala para elegir qué parte se
        ve y acércala si hace falta.
      </p>
      <div
        class="viewport"
        tabindex="0"
        role="img"
        aria-label="Área de recorte. Usa las flechas para mover y + o − para acercar."
        [class.dragging]="dragging()"
        (pointerdown)="startDrag($event)"
        (pointermove)="drag($event)"
        (pointerup)="endDrag($event)"
        (pointercancel)="endDrag($event)"
        (wheel)="wheel($event)"
        (keydown)="key($event)"
      >
        <canvas #view width="640" height="640"></canvas>
        <div class="grid" aria-hidden="true"></div>
      </div>
      <div class="zoom">
        <span aria-hidden="true">−</span>
        <mat-slider min="1" [max]="maxZoom" step="0.01">
          <input
            matSliderThumb
            aria-label="Acercar"
            [value]="zoom()"
            (valueChange)="setZoom($event)"
          />
        </mat-slider>
        <span aria-hidden="true">+</span>
      </div>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button matButton="outlined" type="button" (click)="cancel()">
        Cancelar
      </button>
      <button matButton="filled" type="button" (click)="accept()">
        Usar recorte
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .muted {
      margin: 0 0 16px;
      color: #64748b;
      font-size: 0.9rem;
    }
    .viewport {
      position: relative;
      width: min(360px, 100%);
      aspect-ratio: 1;
      margin: 0 auto;
      overflow: hidden;
      border-radius: 12px;
      background: #f8fafc;
      cursor: grab;
      touch-action: none;
      user-select: none;
      outline: none;

      &.dragging {
        cursor: grabbing;
      }
      &:focus-visible {
        box-shadow: 0 0 0 3px var(--mat-sys-primary);
      }
    }
    canvas {
      display: block;
      width: 100%;
      height: 100%;
    }
    /* Guías de tercios para encuadrar. */
    .grid {
      position: absolute;
      inset: 0;
      pointer-events: none;
      border: 2px solid rgb(255 255 255 / 0.9);
      border-radius: 12px;
      background:
        linear-gradient(
            to right,
            transparent calc(33.33% - 0.5px),
            rgb(255 255 255 / 0.6) calc(33.33% - 0.5px) calc(33.33% + 0.5px),
            transparent calc(33.33% + 0.5px) calc(66.66% - 0.5px),
            rgb(255 255 255 / 0.6) calc(66.66% - 0.5px) calc(66.66% + 0.5px),
            transparent calc(66.66% + 0.5px)
          ),
        linear-gradient(
          to bottom,
          transparent calc(33.33% - 0.5px),
          rgb(255 255 255 / 0.6) calc(33.33% - 0.5px) calc(33.33% + 0.5px),
          transparent calc(33.33% + 0.5px) calc(66.66% - 0.5px),
          rgb(255 255 255 / 0.6) calc(66.66% - 0.5px) calc(66.66% + 0.5px),
          transparent calc(66.66% + 0.5px)
        );
      box-shadow: inset 0 0 0 1px rgb(15 23 42 / 0.15);
    }
    .zoom {
      display: flex;
      align-items: center;
      gap: 8px;
      width: min(360px, 100%);
      margin: 12px auto 0;
      color: #64748b;
      font-size: 1.2rem;

      mat-slider {
        flex: 1;
      }
    }
    mat-dialog-actions {
      flex-wrap: wrap;
      gap: 8px;
      padding: 8px 24px 20px;
    }
  `,
})
export class CropDialog {
  private readonly image = inject<CropData>(MAT_DIALOG_DATA).image;
  private readonly ref =
    inject<MatDialogRef<CropDialog, SquareCrop>>(MatDialogRef);
  private readonly canvas =
    viewChild.required<ElementRef<HTMLCanvasElement>>('view');

  protected readonly maxZoom = MAX_ZOOM;
  protected readonly zoom = signal(1);
  protected readonly dragging = signal(false);

  private readonly minSide = Math.min(this.image.width, this.image.height);
  /** Centro del recorte, en píxeles de la imagen. */
  private readonly center = signal({
    x: this.image.width / 2,
    y: this.image.height / 2,
  });
  private last: { x: number; y: number } | null = null;

  /** Cuadro visible, siempre dentro de la imagen. */
  private readonly crop = computed<SquareCrop>(() => {
    const size = this.minSide / this.zoom();
    const { x, y } = this.center();
    return {
      x: clamp(x - size / 2, 0, this.image.width - size),
      y: clamp(y - size / 2, 0, this.image.height - size),
      size,
    };
  });

  constructor() {
    // Tras el render: si se dibujara antes, fijar el tamaño del lienzo lo borraría.
    afterRenderEffect(() => {
      const context = this.canvas().nativeElement.getContext('2d');
      if (!context) return;
      const { x, y, size } = this.crop();
      context.imageSmoothingQuality = 'high';
      context.clearRect(0, 0, VIEW, VIEW);
      context.drawImage(this.image, x, y, size, size, 0, 0, VIEW, VIEW);
    });
  }

  protected setZoom(value: number): void {
    this.zoom.set(clamp(value, 1, MAX_ZOOM));
    this.settle();
  }

  protected startDrag(event: PointerEvent): void {
    this.dragging.set(true);
    this.last = { x: event.clientX, y: event.clientY };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  }

  protected drag(event: PointerEvent): void {
    if (!this.last) return;
    const width = (event.currentTarget as HTMLElement).clientWidth || 1;
    // Un píxel de pantalla equivale a size / width píxeles de la imagen.
    const scale = this.crop().size / width;
    this.move(
      (this.last.x - event.clientX) * scale,
      (this.last.y - event.clientY) * scale,
    );
    this.last = { x: event.clientX, y: event.clientY };
  }

  protected endDrag(event: PointerEvent): void {
    this.dragging.set(false);
    this.last = null;
    const target = event.currentTarget as HTMLElement;
    if (target.hasPointerCapture(event.pointerId)) {
      target.releasePointerCapture(event.pointerId);
    }
  }

  protected wheel(event: WheelEvent): void {
    event.preventDefault();
    this.setZoom(this.zoom() * (event.deltaY < 0 ? 1.1 : 1 / 1.1));
  }

  protected key(event: KeyboardEvent): void {
    const step = this.crop().size * 0.05;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    if (moves[event.key]) {
      this.move(...moves[event.key]);
    } else if (event.key === '+' || event.key === '=') {
      this.setZoom(this.zoom() + 0.25);
    } else if (event.key === '-') {
      this.setZoom(this.zoom() - 0.25);
    } else {
      return;
    }
    event.preventDefault();
  }

  protected cancel(): void {
    this.ref.close();
  }

  protected accept(): void {
    const { x, y, size } = this.crop();
    this.ref.close({
      x: Math.round(x),
      y: Math.round(y),
      size: Math.round(size),
    });
  }

  private move(dx: number, dy: number): void {
    this.center.update((c) => ({ x: c.x + dx, y: c.y + dy }));
    this.settle();
  }

  /** Lleva el centro al del cuadro ya ajustado, para que no quede "pegado" fuera. */
  private settle(): void {
    const { x, y, size } = this.crop();
    this.center.set({ x: x + size / 2, y: y + size / 2 });
  }
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);
