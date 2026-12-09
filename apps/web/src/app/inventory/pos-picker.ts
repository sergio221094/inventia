import {
  Component,
  booleanAttribute,
  computed,
  effect,
  inject,
  input,
  model,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { AuthService, PointOfSale, TenantsApi, filterBy } from '@org/auth';
import { EMPTY, Subject, catchError, switchMap } from 'rxjs';

/**
 * Sede (punto de venta) sobre la que se trabaja: cada una tiene su inventario.
 *
 * - `allowAll`: añade "Todas las sedes" (valor vacío) para consultar el
 *   inventario completo del comercio.
 * - `onlyActive`: solo sedes activas (las entradas no se aceptan en una cerrada).
 * - Si es obligatoria y el comercio tiene una sola sede, la elige sola.
 */
@Component({
  selector: 'app-pos-picker',
  imports: [MatAutocompleteModule, MatFormFieldModule, MatInputModule],
  template: `
    <mat-form-field appearance="outline" subscriptSizing="dynamic">
      <mat-label>{{ label() }}</mat-label>
      <svg
        matPrefix
        class="search-icon"
        viewBox="0 0 24 24"
        width="20"
        height="20"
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
        matInput
        type="text"
        autocomplete="off"
        [placeholder]="allowAll() ? 'Todas las sedes' : 'Buscar sede…'"
        [value]="text()"
        [disabled]="disabled()"
        [matAutocomplete]="auto"
        (input)="query.set($any($event.target).value)"
        (focus)="$any($event.target).select()"
      />
      <mat-autocomplete
        #auto="matAutocomplete"
        [displayWith]="display"
        (optionSelected)="pointOfSaleId.set($event.option.value)"
        (closed)="query.set(null)"
      >
        @if (allowAll() && !query()) {
          <mat-option value="">Todas las sedes</mat-option>
        }
        @for (point of visible(); track point.id) {
          <mat-option [value]="point.id">
            {{ point.name }}
            @if (!point.active) {
              (inactiva)
            }
          </mat-option>
        }
        @if (query() && visible().length === 0) {
          <p class="no-results" role="status">Ninguna sede coincide.</p>
        }
      </mat-autocomplete>
      @if (failed()) {
        <mat-hint>No pudimos cargar las sedes.</mat-hint>
      } @else if (hint()) {
        <mat-hint>{{ hint() }}</mat-hint>
      } @else if (loaded() && !points().length) {
        <mat-hint
          >Este comercio no tiene sedes activas. Crea una primero.</mat-hint
        >
      }
    </mat-form-field>
  `,
  styles: `
    :host {
      display: block;
    }
    mat-form-field {
      width: 100%;
    }
    .search-icon {
      margin-inline: 14px 4px;
      color: var(--mat-sys-on-surface-variant);
    }
    .no-results {
      margin: 0;
      padding: 12px 16px;
      color: var(--mat-sys-on-surface-variant);
      font-size: 0.9rem;
    }
  `,
})
export class PosPicker {
  /** Comercio del administrador global; los demás usan el suyo. */
  readonly tenantId = input<string>('');
  readonly label = input('Punto de venta');
  readonly allowAll = input(false, { transform: booleanAttribute });
  readonly onlyActive = input(false, { transform: booleanAttribute });
  readonly disabled = input(false);
  readonly hint = input('');
  readonly pointOfSaleId = model('');
  /** Sedes cargadas, para que la pantalla muestre sus nombres. */
  readonly loadedPoints = output<PointOfSale[]>();

  private readonly sessionTenant = inject(AuthService).session()?.user.tenantId;
  private readonly tenants = inject(TenantsApi);
  private readonly request = new Subject<string>();

  /** Texto que escribe quien busca; nulo = no está escribiendo. */
  protected readonly query = signal<string | null>(null);
  protected readonly all = signal<PointOfSale[]>([]);
  protected readonly failed = signal(false);
  protected readonly loaded = signal(false);
  protected readonly points = computed(() =>
    this.onlyActive()
      ? this.all().filter((p) => p.active || p.id === this.pointOfSaleId())
      : this.all(),
  );

  private readonly selectedName = computed(() => {
    const id = this.pointOfSaleId();
    if (!id) return '';
    return this.all().find((p) => p.id === id)?.name ?? '';
  });
  protected readonly text = computed(() => this.query() ?? this.selectedName());
  /** Sin escribir se ven todas; al escribir, las que coinciden. */
  protected readonly visible = computed(() => {
    const query = this.query();
    return query
      ? this.points().filter(
          (p) => filterBy([p], query, (item) => [item.name]).length,
        )
      : this.points();
  });
  protected readonly display = (id: string) =>
    id ? (this.all().find((p) => p.id === id)?.name ?? '') : '';

  constructor() {
    this.request
      .pipe(
        switchMap((tenant) => {
          this.all.set([]);
          this.failed.set(false);
          this.loaded.set(false);
          if (!tenant) return EMPTY;
          return this.tenants.pointsOfSale(tenant).pipe(
            catchError(() => {
              this.failed.set(true);
              return EMPTY;
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((points) => {
        this.all.set(points);
        this.loaded.set(true);
        this.loadedPoints.emit(points);
        const current = this.pointOfSaleId();
        if (current && !points.some((p) => p.id === current)) {
          this.pointOfSaleId.set('');
        }
        const active = points.filter((p) => p.active);
        if (!this.allowAll() && !this.pointOfSaleId() && active.length === 1) {
          this.pointOfSaleId.set(active[0].id);
        }
      });

    effect(() => {
      this.request.next(this.tenantId() || this.sessionTenant || '');
    });
  }
}
