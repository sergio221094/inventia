import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  OnInit,
  inject,
  input,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { RouterLink } from '@angular/router';
import {
  AuthService,
  PointOfSale,
  apiErrorMessage,
  InventoryApi,
  Lot,
  ProductDetail as Detail,
} from '@org/auth';
import { PosPicker } from '../pos-picker';
import { SuspendButton } from '../../shared/suspend-button';

/** Producto con su stock total y el desglose por lotes (primero el que vence antes). */
@Component({
  selector: 'app-product-detail',
  imports: [
    DatePipe,
    DecimalPipe,
    MatButtonModule,
    MatCardModule,
    PosPicker,
    RouterLink,
    SuspendButton,
  ],
  templateUrl: './product-detail.html',
  styleUrl: '../../users/users.scss',
})
export class ProductDetail implements OnInit {
  readonly productId = input.required<string>();
  readonly tenantId = input<string>();
  /** Sede con la que se abrió la pantalla (viene del listado). */
  readonly pointOfSaleId = input<string>();

  private readonly api = inject(InventoryApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly canWrite =
    inject(AuthService).session()?.user.role !== 'seller';
  protected readonly product = signal<Detail | null>(null);
  protected readonly failed = signal(false);
  protected readonly pos = signal('');
  protected readonly points = signal<PointOfSale[]>([]);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly today = new Date().toISOString().slice(0, 10);

  ngOnInit(): void {
    this.pos.set(this.pointOfSaleId() ?? '');
    this.load();
  }

  protected setPos(id: string): void {
    if (id === this.pos()) return;
    this.pos.set(id);
    this.load();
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
        next: (product) => this.product.set(product),
        error: () => this.failed.set(true),
      });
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
