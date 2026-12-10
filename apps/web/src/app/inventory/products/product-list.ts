import { DecimalPipe } from '@angular/common';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { toObservable, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import {
  ActivatedRoute,
  ParamMap,
  Router,
  RouterLink,
} from '@angular/router';
import { AuthService, InventoryApi, ProductPage } from '@org/auth';
import {
  EMPTY,
  catchError,
  combineLatest,
  debounceTime,
  distinctUntilChanged,
  skip,
  switchMap,
  tap,
} from 'rxjs';
import { ListHeader } from '../../shared/list-header';
import { ImageOffIcon } from './image/image-off-icon';
import {
  ProductListFilters,
  ProductListState,
  ProductSort,
} from './product-list-state';
import { PosPicker } from '../pos-picker';
import { TenantPicker } from '../tenant-picker';
import { SkeletonList } from '../../shared/skeleton';

const PAGE = 50;

/** Parámetros de la URL que corresponden a unos filtros. */
function filterParams(filters: ProductListFilters, isPlatformAdmin: boolean) {
  return {
    tenantId: (isPlatformAdmin && filters.tenantId) || null,
    pointOfSaleId: filters.pointOfSaleId || null,
    q: filters.search.trim() || null,
    orden: filters.sort === 'name' ? null : filters.sort,
  };
}

function sameFilters(
  query: ParamMap,
  filters: ProductListFilters,
  isPlatformAdmin: boolean,
): boolean {
  return Object.entries(filterParams(filters, isPlatformAdmin)).every(
    ([key, value]) => query.get(key) === value,
  );
}

/** Catálogo de productos con búsqueda por nombre, SKU o código de barras. */
@Component({
  selector: 'app-product-list',
  imports: [
    SkeletonList,
    ImageOffIcon,
    DecimalPipe,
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
  protected readonly imageSrc = (path: string) => this.api.imageSrc(path);
  /** Imágenes que no cargaron: la tarjeta vuelve al ícono en vez de verse rota. */
  protected readonly brokenImages = signal(new Set<string>());

  protected imageFailed(id: string): void {
    this.brokenImages.update((ids) => new Set(ids).add(id));
  }
  private readonly role = inject(AuthService).session()?.user.role;

  protected readonly isPlatformAdmin = this.role === 'platform_admin';
  protected readonly canWrite = this.role !== 'seller';

  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly state = inject(ProductListState);
  /** Filtros con que se abre: los de la URL o, si no trae, los de la última visita. */
  private readonly initial = this.restore();

  protected readonly tenantId = signal(this.initial.tenantId);
  /** Sede cuyo stock se muestra; vacío = todas las del comercio. */
  protected readonly pointOfSaleId = signal(this.initial.pointOfSaleId);
  protected readonly search = signal(this.initial.search);
  protected readonly sortOptions = [
    { key: 'name', label: 'Nombre' },
    { key: 'sku', label: 'SKU' },
    { key: 'stock', label: 'Stock' },
  ] as const;
  protected readonly sort = signal<ProductSort>(this.initial.sort);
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
  /** Búsqueda ya aplicada (tras la pausa al escribir); es la que se recuerda. */
  private readonly searched = signal(this.initial.search);

  /** Búsqueda de la última consulta, para saber si solo cambió el texto. */
  private lastSearch: string | null = null;
  /** Versión del catálogo con la que se cargó la lista. */
  private seenChanges = this.api.changes();

  constructor() {
    // La pantalla se conserva al ir al detalle y volver; si mientras tanto
    // cambió el catálogo o el stock, se vuelve a consultar (con lo ya cargado).
    effect(() => {
      const version = this.api.changes();
      if (version === this.seenChanges) return;
      this.seenChanges = version;
      this.reload.update((n) => n + 1);
    });
    // Al volver con «← Productos» la URL llega sin filtros: se reponen.
    this.route.queryParamMap
      // La primera lectura ya la usó restore(); solo interesan las de regreso.
      .pipe(skip(1), takeUntilDestroyed())
      .subscribe((query) => {
        const filters = this.state.last;
        if (filters && !sameFilters(query, filters, this.isPlatformAdmin)) {
          this.remember(filters);
        }
      });
    effect(() =>
      this.remember({
        tenantId: this.tenantId(),
        pointOfSaleId: this.pointOfSaleId(),
        search: this.searched(),
        sort: this.sort(),
      }),
    );
    combineLatest([
      toObservable(this.tenantId),
      toObservable(this.pointOfSaleId),
      toObservable(this.search).pipe(debounceTime(250), distinctUntilChanged()),
      toObservable(this.limit),
      toObservable(this.reload),
    ])
      .pipe(
        tap(([, , search]) => this.searched.set(search)),
        tap(() => this.failed.set(false)),
        switchMap(([tenantId, pointOfSaleId, search, limit]) => {
          if (this.isPlatformAdmin && !tenantId) {
            this.page.set(null);
            return EMPTY;
          }
          this.loading.set(true);
          // Si solo cambió la búsqueda, sin pantalla de carga: no corta la escritura.
          const typing = this.lastSearch !== null && search !== this.lastSearch;
          this.lastSearch = search;
          return this.api
            .products(
              {
                search,
                limit,
                ...(pointOfSaleId ? { pointOfSaleId } : {}),
                ...(this.isPlatformAdmin ? { tenantId } : {}),
              },
              { silent: typing },
            )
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

  private restore(): ProductListFilters {
    const query = this.route.snapshot.queryParamMap;
    const last = this.state.last;
    const sort = query.get('orden');
    const fromUrl = ['tenantId', 'pointOfSaleId', 'q', 'orden'].some((k) =>
      query.has(k),
    );
    if (!fromUrl && last) return last;
    return {
      tenantId: this.isPlatformAdmin ? (query.get('tenantId') ?? '') : '',
      pointOfSaleId: query.get('pointOfSaleId') ?? '',
      search: query.get('q') ?? '',
      sort: sort === 'sku' || sort === 'stock' ? sort : 'name',
    };
  }

  /** Guarda los filtros en memoria y en la URL (sin crear entradas en el historial). */
  private remember(filters: ProductListFilters): void {
    this.state.last = filters;
    void this.router.navigate([], {
      relativeTo: this.route,
      replaceUrl: true,
      queryParams: filterParams(filters, this.isPlatformAdmin),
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
