import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  computed,
  DestroyRef,
  OnInit,
  inject,
  input,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, of } from 'rxjs';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { RouterLink } from '@angular/router';
import {
  AuthService,
  PointOfSale,
  apiErrorMessage,
  InventoryApi,
  Lot,
  ProductDetail as Detail,
  TenantsApi,
} from '@org/auth';
import { SuspendButton } from '../../shared/suspend-button';
import { ImageOffIcon } from './image/image-off-icon';
import { ImageViewer, ImageViewerData } from './image/image-viewer';
import { SkeletonCard } from '../../shared/skeleton';

/** aaaa-mm-dd → dd/mm/aaaa, como se muestra en la tabla. */
function shownDate(iso: string): string {
  const [year, month, day] = iso.slice(0, 10).split('-');
  return `${day}/${month}/${year}`;
}

/** Producto con su stock total y el desglose por lotes (primero los más recientes). */
@Component({
  selector: 'app-product-detail',
  imports: [
    SkeletonCard,
    DatePipe,
    DecimalPipe,
    ImageOffIcon,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    RouterLink,
    SuspendButton,
  ],
  templateUrl: './product-detail.html',
  styleUrl: './product-detail.scss',
  host: { class: 'page-wide' },
})
export class ProductDetail implements OnInit {
  readonly productId = input.required<string>();
  readonly tenantId = input<string>();
  /** Sede con la que se abrió la pantalla (viene del listado). */
  readonly pointOfSaleId = input<string>();

  private readonly api = inject(InventoryApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly dialog = inject(MatDialog);
  private readonly tenants = inject(TenantsApi);
  protected readonly imageSrc = (path: string) => this.api.imageSrc(path);
  /** Si la imagen no carga, se muestra el ícono en vez de un recuadro roto. */
  protected readonly imageBroken = signal(false);

  protected readonly canWrite =
    inject(AuthService).session()?.user.role !== 'seller';
  protected readonly product = signal<Detail | null>(null);
  protected readonly failed = signal(false);
  protected readonly pos = signal('');
  protected readonly points = signal<PointOfSale[]>([]);
  protected readonly query = signal('');
  protected readonly shownLots = computed(() => {
    const text = this.query().trim().toLowerCase();
    // La API los entrega por vencimiento (FEFO); aquí se ven los más recientes
    // arriba: por fecha de ingreso y, el mismo día, por el que se creó después.
    const lots = [...(this.product()?.lots ?? [])].sort(
      (a, b) =>
        (b.entryDate ?? '').localeCompare(a.entryDate ?? '') ||
        b.createdAt.localeCompare(a.createdAt),
    );
    if (!text) return lots;
    // Fechas como se ven (dd/mm/aaaa); también acepta - o . como separador.
    const asDate = text.replace(/[-.]/g, '/');
    return lots.filter(
      (lot) =>
        lot.lotCode.toLowerCase().includes(text) ||
        this.posName(lot.pointOfSaleId).toLowerCase().includes(text) ||
        [lot.entryDate, lot.expiresAt].some(
          (date) =>
            !!date && (shownDate(date).includes(asDate) || date.includes(text)),
        ),
    );
  });
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly today = new Date().toISOString().slice(0, 10);

  protected openImage(path: string, name: string): void {
    this.dialog.open<ImageViewer, ImageViewerData>(ImageViewer, {
      data: { src: this.imageSrc(path), name },
      maxWidth: 'calc(100vw - 16px)',
      autoFocus: '.close',
      ariaLabel: `Imagen de ${name}`,
    });
  }

  ngOnInit(): void {
    this.pos.set(this.pointOfSaleId() ?? '');
    this.load();
  }

  /** Porcentaje del lote que aún queda (para la barra de existencia). */
  protected percent(lot: Lot): number {
    return lot.initialQuantity
      ? Math.min(
          100,
          Math.round((lot.currentQuantity / lot.initialQuantity) * 100),
        )
      : 0;
  }

  protected copy(code: string): void {
    void navigator.clipboard?.writeText(code);
  }

  protected posName(id: string): string {
    return this.points().find((p) => p.id === id)?.name ?? '—';
  }

  protected load(): void {
    this.failed.set(false);
    this.api
      .product(this.productId(), this.pos() || undefined)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (product) => {
          this.product.set(product);
          this.loadPoints(product.tenantId);
        },
        error: () => this.failed.set(true),
      });
  }

  /**
   * Nombres de las sedes, para la tabla de lotes. La sede se elige en el
   * listado; aquí solo se muestra.
   */
  private loadPoints(tenantId: string): void {
    // Un vendedor no puede listar sedes (403): ve la tabla como antes.
    if (!this.canWrite || this.points().length) return;
    this.tenants
      .pointsOfSale(tenantId)
      .pipe(
        catchError(() => of([] as PointOfSale[])),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((points) => this.points.set(points));
  }

  protected isExpired(lot: Lot): boolean {
    return !!lot.expiresAt && lot.expiresAt.slice(0, 10) < this.today;
  }

  protected statusLabel(lot: Lot): string {
    if (lot.status === 'blocked') return 'Bloqueado';
    if (lot.status === 'depleted') return 'Agotado';
    return this.isExpired(lot) ? 'Vencido' : 'Activo';
  }

  protected setActive(suspended: boolean): void {
    this.busy.set(true);
    this.error.set(null);
    this.api.setProductActive(this.productId(), !suspended).subscribe({
      next: () => {
        this.busy.set(false);
        this.load();
      },
      error: (response: HttpErrorResponse) => {
        this.busy.set(false);
        this.error.set(
          apiErrorMessage(
            response,
            'No pudimos cambiar el estado del producto.',
          ),
        );
      },
    });
  }
}
