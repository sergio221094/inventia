import {
  Component,
  computed,
  inject,
  input,
  model,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { Tenant, TenantsApi, filterBy } from '@org/auth';

/**
 * Comercio sobre el que trabaja el administrador global. Los demás roles no lo
 * ven: la API usa su propio comercio. Es un campo de texto con búsqueda: al
 * escribir se filtran los comercios por nombre o NIT.
 */
@Component({
  selector: 'app-tenant-picker',
  imports: [MatAutocompleteModule, MatFormFieldModule, MatInputModule],
  template: `
    <mat-form-field
      class="search"
      appearance="outline"
      subscriptSizing="dynamic"
    >
      <mat-label>Comercio</mat-label>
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
        stroke-linejoin="round"
        aria-hidden="true"
      >
        @switch (icon()) {
          @case ('store') {
            <path d="M4 9.5 5.5 4h13L20 9.5" />
            <path d="M4 9.5a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0" />
            <path d="M5.5 12v8h13v-8M10 20v-5h4v5" />
          }
          @case ('place') {
            <path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21Z" />
            <circle cx="12" cy="9.5" r="2.5" />
          }
          @default {
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          }
        }
      </svg>
      <input
        matInput
        type="text"
        autocomplete="off"
        placeholder="Buscar comercio…"
        [value]="text()"
        [matAutocomplete]="auto"
        (input)="query.set($any($event.target).value)"
        (focus)="$any($event.target).select()"
      />
      @if (icon() !== 'search') {
        <svg
          matSuffix
          class="chevron"
          viewBox="0 0 24 24"
          width="20"
          height="20"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      }
      <mat-autocomplete
        #auto="matAutocomplete"
        [displayWith]="display"
        (optionSelected)="tenantId.set($event.option.value)"
        (closed)="query.set(null)"
      >
        @for (tenant of visible(); track tenant.id) {
          <mat-option [value]="tenant.id">{{ tenant.name }}</mat-option>
        }
        @if (visible().length === 0) {
          <p class="no-results" role="status">Ningún comercio coincide.</p>
        }
      </mat-autocomplete>
      @if (failed()) {
        <mat-hint>No pudimos cargar los comercios.</mat-hint>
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
    .chevron {
      margin-inline: 4px 12px;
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
export class TenantPicker {
  /** Ícono del campo; con uno distinto a la lupa se muestra además la flecha de lista. */
  readonly icon = input<'search' | 'store' | 'place'>('search');
  readonly tenantId = model('');
  protected readonly tenants = signal<Tenant[]>([]);
  protected readonly failed = signal(false);
  /** Texto que escribe quien busca; nulo = no está escribiendo. */
  protected readonly query = signal<string | null>(null);

  private readonly selectedName = computed(
    () => this.tenants().find((t) => t.id === this.tenantId())?.name ?? '',
  );
  protected readonly text = computed(() => this.query() ?? this.selectedName());
  /** Sin escribir se ven todos; al escribir, los que coinciden. */
  protected readonly visible = computed(() => {
    const query = this.query();
    return query
      ? this.tenants().filter(
          (t) => filterBy([t], query, (item) => [item.name, item.taxId]).length,
        )
      : this.tenants();
  });
  protected readonly display = (id: string) =>
    this.tenants().find((t) => t.id === id)?.name ?? '';

  constructor() {
    inject(TenantsApi)
      .list()
      .pipe(takeUntilDestroyed())
      .subscribe({
        next: (tenants) => this.tenants.set(tenants),
        error: () => this.failed.set(true),
      });
  }
}
