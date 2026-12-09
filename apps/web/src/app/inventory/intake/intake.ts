import { DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { toObservable, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import {
  MatAutocompleteModule,
  MatAutocompleteTrigger,
} from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { RouterLink } from '@angular/router';
import {
  catchError,
  debounceTime,
  distinctUntilChanged,
  filter,
  map,
  of,
  switchMap,
  tap,
} from 'rxjs';
import {
  AuthService,
  InventoryApi,
  Lot,
  PointOfSale,
  ProductDetail,
  ProductListItem,
  ReceiptResult,
  MAX_UNIT_FIELDS,
  checkUnitCodes,
  apiErrorMessage,
  setCodeAt,
  unitSlots,
} from '@org/auth';
import { PosPicker } from '../pos-picker';
import { TenantPicker } from '../tenant-picker';

/** Día de hoy en la zona del usuario (AAAA-MM-DD). */
const today = () => new Date().toLocaleDateString('sv-SE');

/**
 * Ingreso de existencias, en cascada: Comercio → Punto de venta → Producto →
 * Lote e ingreso. Solo registra entradas de mercancía a una sede.
 *
 * El campo de producto y el de códigos por unidad están pensados para la
 * pistola lectora: escribe el código y envía Enter.
 */
@Component({
  selector: 'app-intake',
  imports: [
    DecimalPipe,
    FormsModule,
    MatButtonModule,
    MatAutocompleteModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    PosPicker,
    RouterLink,
    TenantPicker,
  ],
  templateUrl: './intake.html',
  styleUrl: './intake.scss',
  host: { class: 'page-wide' },
})
export class Intake {
  private readonly api = inject(InventoryApi);
  protected readonly isPlatformAdmin =
    inject(AuthService).session()?.user.role === 'platform_admin';

  private readonly scan = viewChild<ElementRef<HTMLInputElement>>('scan');
  private readonly trigger = viewChild(MatAutocompleteTrigger);
  private readonly unitFields =
    viewChildren<ElementRef<HTMLInputElement>>('unitField');
  private readonly quantityBox =
    viewChild<ElementRef<HTMLInputElement>>('quantityInput');

  // Paso 1 y 2
  protected readonly tenantId = signal('');
  protected readonly pointOfSaleId = signal('');
  protected readonly points = signal<PointOfSale[]>([]);
  protected readonly pointName = computed(
    () => this.points().find((p) => p.id === this.pointOfSaleId())?.name ?? '',
  );

  // Paso 3: búsqueda de producto
  protected readonly code = signal('');
  protected readonly suggestions = signal<ProductListItem[]>([]);
  protected readonly searching = signal(false);
  /** Ya hubo una búsqueda para el texto actual (para avisar si no halló nada). */
  protected readonly searched = signal(false);
  protected readonly searchError = signal<string | null>(null);
  protected readonly product = signal<ProductDetail | null>(null);

  // Paso 4: lote e ingreso
  protected readonly entryDate = signal(today());
  protected readonly quantity = signal<number | null>(1);
  protected readonly unitCost = signal<number | null>(null);
  protected readonly lotCode = signal('');
  protected readonly expirationDate = signal('');
  protected readonly extra = signal<{ name: string; value: string }[]>([]);
  protected readonly reference = signal('');

  // Códigos por unidad (opcional)
  /** Se marca para ingresar el código de cada unidad (si no, solo la cantidad). */
  protected readonly useCodes = signal(false);
  /** Lo escrito en cada campo; el campo i es la unidad i + 1. */
  protected readonly unitValues = signal<string[]>([]);
  protected readonly maxUnitFields = MAX_UNIT_FIELDS;
  protected readonly slots = computed(() => unitSlots(this.quantity()));
  protected readonly codeCheck = computed(() =>
    checkUnitCodes(this.unitValues(), this.quantity()),
  );

  protected readonly sending = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly result = signal<ReceiptResult | null>(null);

  protected readonly maxDate = today();
  protected readonly needsTenant = computed(
    () => this.isPlatformAdmin && !this.tenantId(),
  );
  protected readonly showPos = computed(() => !this.needsTenant());
  protected readonly showProduct = computed(
    () => this.showPos() && !!this.pointOfSaleId(),
  );
  /** Lotes de esta sede (la consulta ya viene filtrada por sede). */
  protected readonly activeLots = computed<Lot[]>(() =>
    (this.product()?.lots ?? []).filter((lot) => lot.status === 'active'),
  );
  protected readonly total = computed(
    () => (this.quantity() ?? 0) * (this.unitCost() ?? 0),
  );

  /** Lo que la API rechazaría; se avisa antes de enviar. */
  protected readonly problems = computed(() => {
    const product = this.product();
    if (!product) return [];
    const list: string[] = [];
    const quantity = this.quantity();
    if (!quantity || !Number.isInteger(quantity) || quantity < 1) {
      list.push('La cantidad debe ser un entero positivo.');
    }
    if (this.useCodes() && quantity) {
      const check = this.codeCheck();
      if (quantity > MAX_UNIT_FIELDS) {
        list.push(
          `Para ingresar códigos por unidad, la cantidad máxima es ${MAX_UNIT_FIELDS}. Desmarca la opción o divide el ingreso.`,
        );
      } else {
        if (check.missing) {
          list.push(
            `Faltan ${check.missing} códigos de unidad (hay ${quantity} unidades).`,
          );
        }
        if (check.duplicates.length) {
          list.push(`Códigos repetidos: ${check.duplicates.join(', ')}.`);
        }
      }
    }
    if (this.entryDate() > this.maxDate) {
      list.push('La fecha de ingreso no puede ser futura.');
    }
    if (product.tracksLots && !this.lotCode().trim()) {
      list.push('Este producto exige código de lote.');
    }
    if (product.tracksExpiration) {
      if (!this.expirationDate()) list.push('Falta la fecha de vencimiento.');
      else if (this.expirationDate() < this.maxDate) {
        list.push('El lote ya está vencido.');
      }
    }
    const cost = this.unitCost();
    if (cost === null || cost === undefined) {
      if (
        !this.lotCode().trim() ||
        !this.activeLots().some((l) => l.lotCode === this.lotCode().trim())
      ) {
        list.push('Indica el costo unitario del lote.');
      }
    } else if (cost < 0) list.push('El costo no puede ser negativo.');
    return list;
  });

  constructor() {
    // El lector escribe donde esté el foco: arranca en el primer campo útil.
    afterNextRender(() => this.focusProduct());
    this.watchSearch();
  }

  // ---------- Paso 3: producto ----------

  /** Búsqueda mientras se escribe: por nombre, SKU o código de barras. */
  private watchSearch(): void {
    toObservable(this.code)
      .pipe(
        debounceTime(250),
        map((text) => text.trim()),
        distinctUntilChanged(),
        tap((text) => {
          this.searchError.set(null);
          this.searched.set(false);
          if (text.length < 2) this.suggestions.set([]);
        }),
        filter((text) => text.length >= 2 && this.showProduct()),
        switchMap((text) => {
          this.searching.set(true);
          return this.api
            .products({
              search: text,
              active: true,
              limit: 8,
              pointOfSaleId: this.pointOfSaleId(),
              ...(this.isPlatformAdmin ? { tenantId: this.tenantId() } : {}),
            })
            .pipe(catchError(() => of(null)));
        }),
        takeUntilDestroyed(),
      )
      .subscribe((page) => {
        this.searching.set(false);
        this.searched.set(true);
        this.suggestions.set(page?.items ?? []);
        if (!page) this.searchError.set('No pudimos buscar el producto.');
      });
  }

  /** Enter en el campo de producto: con una sola coincidencia, la elige. */
  protected onEnter(event: Event): void {
    event.preventDefault();
    if (this.trigger()?.activeOption) return;
    const only = this.suggestions();
    if (only.length === 1) this.pickItem(only[0]);
  }

  protected pickItem(item: ProductListItem): void {
    this.suggestions.set([]);
    this.searched.set(false);
    this.searching.set(true);
    this.api.product(item.id, this.pointOfSaleId()).subscribe({
      next: (product) => {
        this.searching.set(false);
        this.pick(product);
      },
      error: () => {
        this.searching.set(false);
        this.searchError.set('No pudimos cargar el producto.');
      },
    });
  }

  private pick(product: ProductDetail): void {
    if (!product.active) {
      this.searchError.set(
        `"${product.name}" está inactivo y no admite ingresos.`,
      );
      this.focusProduct();
      return;
    }
    this.resetForm();
    this.product.set(product);
    this.code.set('');
    this.result.set(null);
    setTimeout(() => this.quantityBox()?.nativeElement.select());
  }

  /** Cambió el comercio o la sede: lo que dependía de ellos ya no vale. */
  protected scopeChanged(): void {
    this.product.set(null);
    this.suggestions.set([]);
    this.searchError.set(null);
    this.result.set(null);
    this.resetForm();
    this.focusProduct();
  }

  protected cancel(): void {
    this.product.set(null);
    this.resetForm();
    this.focusProduct();
  }

  private resetForm(): void {
    this.entryDate.set(today());
    this.quantity.set(1);
    this.unitCost.set(null);
    this.lotCode.set('');
    this.expirationDate.set('');
    this.extra.set([]);
    this.reference.set('');
    this.useCodes.set(false);
    this.unitValues.set([]);
    this.error.set(null);
  }

  // ---------- Paso 4: lote ----------

  /** Suma a un lote existente: copia sus datos para no chocar (LOT_CONFLICT). */
  /** Texto que se está escribiendo para buscar un lote (null = mostrar la elección). */
  protected readonly lotQuery = signal<string | null>(null);

  protected readonly lotOptions = computed(() => {
    const query = (this.lotQuery() ?? '').trim().toLowerCase();
    return this.activeLots().filter((lot) =>
      lot.lotCode.toLowerCase().includes(query),
    );
  });

  /** Lo que muestra el campo cuando no se está buscando. */
  protected readonly lotFieldText = computed(() => {
    const typed = this.lotQuery();
    if (typed !== null) return typed;
    const code = this.lotCode();
    const lot = this.activeLots().find((item) => item.lotCode === code);
    return lot
      ? `${lot.lotCode} (${lot.currentQuantity} unidades)`
      : 'Lote nuevo';
  });

  protected chooseLot(value: Lot | 'new'): void {
    this.lotQuery.set(null);
    this.useLot(value === 'new' ? null : value);
  }

  protected useLot(lot: Lot | null): void {
    if (!lot) {
      this.lotCode.set('');
      return;
    }
    this.lotCode.set(lot.lotCode);
    this.unitCost.set(Number(lot.unitCost));
    this.expirationDate.set(lot.expiresAt ? lot.expiresAt.slice(0, 10) : '');
    this.extra.set(
      Object.entries(lot.attributes ?? {}).map(([name, value]) => ({
        name,
        value: String(value),
      })),
    );
  }

  protected addExtra(): void {
    this.extra.update((list) => [...list, { name: '', value: '' }]);
  }

  protected setExtra(index: number, key: 'name' | 'value', text: string): void {
    this.extra.update((list) =>
      list.map((item, i) => (i === index ? { ...item, [key]: text } : item)),
    );
  }

  protected removeExtra(index: number): void {
    this.extra.update((list) => list.filter((_, i) => i !== index));
  }

  // ---------- Códigos por unidad ----------

  /** Marcar/desmarcar «Ingresar códigos de barras»; al marcar, el foco va al primer campo. */
  protected toggleCodes(on: boolean): void {
    this.useCodes.set(on);
    if (on) setTimeout(() => this.unitFields()[0]?.nativeElement.focus());
  }

  protected setCode(index: number, value: string): void {
    this.unitValues.update((values) => setCodeAt(values, index, value));
  }

  protected codeAt(index: number): string {
    return this.unitValues()[index] ?? '';
  }

  /** ¿Este campo repite el código de otro? */
  protected isDuplicate(index: number): boolean {
    const code = this.codeAt(index).trim();
    return !!code && this.codeCheck().duplicates.includes(code);
  }

  /**
   * Enter en un campo (el lector lo envía al terminar cada código): pasa al
   * siguiente; en el último, el foco queda listo para registrar.
   */
  protected nextField(event: Event, index: number): void {
    event.preventDefault();
    const next = this.unitFields()[index + 1];
    if (next) next.nativeElement.focus();
    else (event.target as HTMLInputElement).blur();
  }

  // ---------- Guardar ----------

  protected save(): void {
    const product = this.product();
    if (!product || this.sending() || this.problems().length) return;
    this.sending.set(true);
    this.error.set(null);
    const extra = Object.fromEntries(
      this.extra()
        .filter((e) => e.name.trim())
        .map((e) => [e.name.trim(), e.value.trim()]),
    );
    const cost = this.unitCost();
    const lot = this.lotCode().trim();
    const reference = this.reference().trim();
    this.api
      .receive({
        ...(this.isPlatformAdmin ? { tenantId: this.tenantId() } : {}),
        pointOfSaleId: this.pointOfSaleId(),
        productId: product.id,
        quantity: this.quantity() as number,
        entryDate: this.entryDate(),
        ...(cost !== null ? { unitCost: cost } : {}),
        ...(lot ? { lotCode: lot } : {}),
        ...(this.expirationDate()
          ? { expirationDate: this.expirationDate() }
          : {}),
        ...(Object.keys(extra).length ? { extraAttributes: extra } : {}),
        ...(reference ? { reference } : {}),
        // Sin códigos, el ingreso es solo por cantidad.
        ...(this.useCodes() ? { unitBarcodes: this.codeCheck().codes } : {}),
      })
      .subscribe({
        next: (result) => {
          this.sending.set(false);
          this.result.set(result);
          this.product.set(null);
          this.resetForm();
          this.focusProduct();
        },
        error: (response: HttpErrorResponse) => {
          this.sending.set(false);
          this.error.set(
            apiErrorMessage(
              response,
              'No pudimos registrar el ingreso. No se guardó nada; intenta de nuevo.',
            ),
          );
        },
      });
  }

  /** El campo queda vacío al elegir: el producto elegido se muestra más abajo. */
  protected readonly clearDisplay = () => '';

  protected focusProduct(): void {
    setTimeout(() => this.scan()?.nativeElement.focus());
  }
}
