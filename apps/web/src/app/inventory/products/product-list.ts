import { Component, computed, inject, signal } from '@angular/core';
import { toObservable, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { RouterLink } from '@angular/router';
import { AuthService, InventoryApi, ProductPage } from '@org/auth';
import {
  EMPTY,
  catchError,
  combineLatest,
  debounceTime,
  distinctUntilChanged,
  switchMap,
  tap,
} from 'rxjs';
import { ListHeader } from '../../shared/list-header';
import { PosPicker } from '../pos-picker';
import { TenantPicker } from '../tenant-picker';

const PAGE = 50;

/** Catálogo de productos con búsqueda por nombre, SKU o código de barras. */
@Component({
  selector: 'app-product-list',
  imports: [
    FormsModule,
    ListHeader,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatMenuModule,
    PosPicker,
    RouterLink,
    TenantPicker,
  ],
  templateUrl: './product-list.html',
  styleUrl: './product-list.scss',
  host: { class: 'page-wide' },
})
export class ProductList {
  private readonly api = inject(InventoryApi);
  private readonly role = inject(AuthService).session()?.user.role;

  protected readonly isPlatformAdmin = this.role === 'platform_admin';
  protected readonly canWrite = this.role !== 'seller';

  protected readonly tenantId = signal('');
  /** Sede cuyo stock se muestra; vacío = todas las del comercio. */
  protected readonly pointOfSaleId = signal('');
  protected readonly search = signal('');
  protected readonly sortOptions = [
    { key: 'name', label: 'Nombre' },
    { key: 'sku', label: 'SKU' },
    { key: 'stock', label: 'Stock' },
  ] as const;
  protected readonly sort = signal<'name' | 'sku' | 'stock'>('name');
  protected readonly sortLabel = computed(
    () => this.sortOptions.find((o) => o.key === this.sort())?.label,
  );
  protected readonly limit = signal(PAGE);
  protected readonly page = signal<ProductPage | null>(null);
  /** Los productos cargados, en el orden elegido (la API los entrega por nombre). */
  protected readonly sorted = computed(() => {
    const items = [...(this.page()?.items ?? [])];
    const key = this.sort();
    if (key === 'sku') items.sort((a, b) => a.sku.localeCompare(b.sku));
    if (key === 'stock') items.sort((a, b) => b.onHand - a.onHand);
    return items;
  });
  protected readonly failed = signal(false);
  protected readonly loading = signal(false);
  private readonly reload = signal(0);

  constructor() {
    combineLatest([
      toObservable(this.tenantId),
      toObservable(this.pointOfSaleId),
      toObservable(this.search).pipe(debounceTime(250), distinctUntilChanged()),
      toObservable(this.limit),
      toObservable(this.reload),
    ])
      .pipe(
        tap(() => this.failed.set(false)),
        switchMap(([tenantId, pointOfSaleId, search, limit]) => {
          if (this.isPlatformAdmin && !tenantId) {
            this.page.set(null);
            return EMPTY;
          }
          this.loading.set(true);
          return this.api
            .products({
              search,
              limit,
              ...(pointOfSaleId ? { pointOfSaleId } : {}),
              ...(this.isPlatformAdmin ? { tenantId } : {}),
            })
            .pipe(
              catchError(() => {
                this.failed.set(true);
                this.loading.set(false);
                return EMPTY;
              }),
            );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((page) => {
        this.loading.set(false);
        this.page.set(page);
      });
  }

  /** Parámetros que acompañan a las pantallas de detalle y edición. */
  protected context() {
    return {
      ...(this.isPlatformAdmin ? { tenantId: this.tenantId() } : {}),
      ...(this.pointOfSaleId() ? { pointOfSaleId: this.pointOfSaleId() } : {}),
    };
  }

  protected more(): void {
    this.limit.update((n) => n + PAGE);
  }

  protected retry(): void {
    this.reload.update((n) => n + 1);
  }
}
