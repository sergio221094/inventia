import { DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  ElementRef,
  WritableSignal,
  afterNextRender,
  computed,
  inject,
  linkedSignal,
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
import { MatDialog } from '@angular/material/dialog';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatInputModule } from '@angular/material/input';
import { Router, RouterLink } from '@angular/router';
import {
  catchError,
  debounceTime,
  distinctUntilChanged,
  filter,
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
import {
  NoMarginChoice,
  NoMarginData,
  NoMarginDialog,
} from './no-margin-dialog';
import { fromIsoDate, toIsoDate } from '../../shared/dates';
import { PosPicker } from '../pos-picker';
import { TenantPicker } from '../tenant-picker';
import { suggestLotCode } from './lot-code';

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
    MatDatepickerModule,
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
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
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
  /** Se hizo clic en el campo vacío: mostrar el catálogo sin filtrar. */
  protected readonly browsing = signal(false);
  /** Total del catálogo cuando la lista no los alcanza a mostrar todos. */
  protected readonly totalProducts = signal(0);
  protected readonly browseLimit = 50;
  protected readonly product = signal<ProductDetail | null>(null);

  // Paso 4: lote e ingreso
  protected readonly entryDate = signal(today());
  protected readonly quantity = signal<number | null>(1);
  /** Lo pagado por toda la tanda (lote nuevo). */
  protected readonly lotCost = signal<number | null>(null);
  /** Envío, fletes… de la tanda; vacío cuenta como 0. */
  protected readonly additionalCosts = signal<number | null>(null);
  protected readonly lotCode = signal('');
  /** Código propuesto para el lote nuevo; si el usuario lo cambia, deja de mostrarse la ayuda. */
  protected readonly suggestedLot = signal('');
  protected readonly expirationDate = signal('');

  // Selectores de fecha: trabajan con Date; las fechas de arriba siguen siendo
  // texto AAAA-MM-DD (lo que validan y envían). Se recalculan cuando el código
  // cambia la fecha (reinicio, lote elegido).
  protected readonly entryDateValue = linkedSignal(() =>
    fromIsoDate(this.entryDate()),
  );
  protected readonly expirationValue = linkedSignal(() =>
    fromIsoDate(this.expirationDate()),
  );
  /** Lo escrito a mano no es una fecha válida (p. ej. 31/02/2027). */
  protected readonly badDates = signal<{ entry?: boolean; expiry?: boolean }>(
    {},
  );
  protected readonly todayDate = fromIsoDate(today()) as Date;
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
  /** Lote existente elegido: su costo por unidad ya está fijado. */
  protected readonly existingLot = computed(() => {
    const code = this.lotCode().trim();
    return code
      ? this.activeLots().find((lot) => lot.lotCode === code)
      : undefined;
  });

  /** Costo por unidad: el del lote existente o (costo del lote + adicionales) / unidades. */
  protected readonly unitCost = computed<number | null>(() => {
    const lot = this.existingLot();
    if (lot) return Number(lot.unitCost);
    const lotCost = this.lotCost();
    const quantity = this.quantity();
    if (
      lotCost === null ||
      lotCost === undefined ||
      !quantity ||
      quantity < 1
    ) {
      return null;
    }
    return (lotCost + (this.additionalCosts() ?? 0)) / quantity;
  });

  protected readonly salePrice = computed(() => {
    const price = this.product()?.salePrice;
    return price === null || price === undefined ? null : Number(price);
  });

  protected readonly profitPerUnit = computed(() => {
    const cost = this.unitCost();
    const price = this.salePrice();
    return cost === null || price === null ? null : price - cost;
  });

  protected readonly profitPerLot = computed(() => {
    const profit = this.profitPerUnit();
    return profit === null ? null : profit * (this.quantity() ?? 0);
  });

  /** El costo por unidad iguala o supera el valor de venta: no hay ganancia. */
  protected readonly noMargin = computed(() => {
    const profit = this.profitPerUnit();
    return profit !== null && profit <= 0;
  });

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
    if (this.badDates().entry) {
      list.push('La fecha de ingreso no es válida (usa dd/mm/aaaa).');
    } else if (this.entryDate() > this.maxDate) {
      list.push('La fecha de ingreso no puede ser futura.');
    }
    if (product.tracksLots && !this.lotCode().trim()) {
      list.push('Este producto exige código de lote.');
    }
    if (this.badDates().expiry) {
      list.push('La fecha de vencimiento no es válida (usa dd/mm/aaaa).');
    } else if (product.tracksExpiration) {
      if (!this.expirationDate()) list.push('Falta la fecha de vencimiento.');
      else if (this.expirationDate() < this.maxDate) {
        list.push('El lote ya está vencido.');
      }
    }
    if (!this.existingLot()) {
      const lotCost = this.lotCost();
      const extra = this.additionalCosts();
      if (lotCost === null || lotCost === undefined) {
        list.push('Indica el costo del lote.');
      } else if (lotCost < 0) {
        list.push('El costo del lote no puede ser negativo.');
      }
      if (extra !== null && extra !== undefined && extra < 0) {
        list.push('Los costos adicionales no pueden ser negativos.');
      }
    }
    // El margen no va aquí: se avisa con el modal (y en el resumen) para que el
    // usuario vea por qué no puede registrar.
    return list;
  });

  constructor() {
    // El lector escribe donde esté el foco: arranca en el primer campo útil.
    afterNextRender(() => this.focusProduct());
    this.watchSearch();
  }

  // ---------- Paso 3: producto ----------

  /**
   * Búsqueda mientras se escribe (por nombre, SKU o código de barras) o, con el
   * campo vacío y un clic, el catálogo completo con el stock de la sede.
   */
  private readonly searchQuery = computed(() => ({
    text: this.code().trim(),
    browse: this.browsing(),
    pointOfSaleId: this.pointOfSaleId(),
    tenantId: this.tenantId(),
  }));

  private watchSearch(): void {
    toObservable(this.searchQuery)
      .pipe(
        debounceTime(250),
        distinctUntilChanged(
          (a, b) =>
            a.text === b.text &&
            a.browse === b.browse &&
            a.pointOfSaleId === b.pointOfSaleId &&
            a.tenantId === b.tenantId,
        ),
        tap(({ text, browse }) => {
          this.searchError.set(null);
          this.searched.set(false);
          if (text.length < 2 && !(browse && !text)) {
            this.suggestions.set([]);
          }
        }),
        filter(
          ({ text, browse }) =>
            (text.length >= 2 || (browse && !text)) && this.showProduct(),
        ),
        switchMap(({ text }) => {
          this.searching.set(true);
          return this.api
            .products(
              {
                ...(text ? { search: text } : {}),
                active: true,
                limit: text ? 8 : this.browseLimit,
                pointOfSaleId: this.pointOfSaleId(),
                ...(this.isPlatformAdmin ? { tenantId: this.tenantId() } : {}),
              },
              // Mientras escribe: la lista desplegable ya indica que busca.
              { silent: true },
            )
            .pipe(catchError(() => of(null)));
        }),
        takeUntilDestroyed(),
      )
      .subscribe((page) => {
        this.searching.set(false);
        this.searched.set(true);
        this.suggestions.set(page?.items ?? []);
        this.totalProducts.set(page?.total ?? 0);
        if (!page) this.searchError.set('No pudimos buscar el producto.');
      });
  }

  /** Clic en el campo: con él vacío, despliega todos los productos. */
  protected browse(): void {
    if (!this.code().trim()) this.browsing.set(true);
  }

  /** Enter en el campo de producto: con una sola coincidencia, la elige. */
  protected onEnter(event: Event): void {
    event.preventDefault();
    if (this.trigger()?.activeOption) return;
    const only = this.suggestions();
    if (only.length === 1) this.pickItem(only[0]);
  }

  protected pickItem(item: ProductListItem): void {
    this.browsing.set(false);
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
    this.suggestLot();
    this.code.set('');
    this.result.set(null);
    setTimeout(() => this.quantityBox()?.nativeElement.select());
  }

  /** Cambió el comercio o la sede: lo que dependía de ellos ya no vale. */
  protected scopeChanged(): void {
    this.browsing.set(false);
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

  /**
   * Lote nuevo: si el producto exige lote, propone el siguiente código según
   * los que ya tiene en la sede (se puede cambiar); si no, queda vacío y la
   * API genera uno.
   */
  private suggestLot(): void {
    const product = this.product();
    this.lotCode.set(
      product?.tracksLots ? suggestLotCode(product.lots, today()) : '',
    );
    this.suggestedLot.set(this.lotCode());
  }

  private resetForm(): void {
    this.entryDate.set(today());
    this.quantity.set(1);
    this.lotCost.set(null);
    this.additionalCosts.set(null);
    this.lotCode.set('');
    this.expirationDate.set('');
    this.badDates.set({});
    this.extra.set([]);
    this.reference.set('');
    this.useCodes.set(false);
    this.unitValues.set([]);
    this.error.set(null);
  }

  /**
   * Cambio en un selector de fecha. Una fecha válida (o el campo vacío) pasa al
   * texto AAAA-MM-DD; un texto inválido solo se marca, sin borrar lo escrito.
   */
  protected setDate(field: 'entry' | 'expiry', date: Date | null): void {
    const value =
      field === 'entry' ? this.entryDateValue : this.expirationValue;
    value.set(date);
    const invalid = !!date && isNaN(date.getTime());
    this.badDates.update((bad) => ({ ...bad, [field]: invalid }));
    if (invalid) return;
    (field === 'entry' ? this.entryDate : this.expirationDate).set(
      toIsoDate(date),
    );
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
    return this.displayLot(
      this.activeLots().find((item) => item.lotCode === code) ?? 'new',
    );
  });

  /**
   * Texto de una opción en el campo. El autocompletado escribe en el campo lo
   * que devuelve esta función al elegir; sin ella pondría el valor crudo
   * («new»).
   */
  protected readonly displayLot = (value: Lot | 'new' | null): string =>
    value && value !== 'new'
      ? `${value.lotCode} (${value.currentQuantity} unidades)`
      : 'Lote nuevo';

  protected chooseLot(value: Lot | 'new'): void {
    this.lotQuery.set(null);
    this.useLot(value === 'new' ? null : value);
  }

  protected useLot(lot: Lot | null): void {
    if (!lot) {
      this.suggestLot();
      return;
    }
    // Su costo por unidad queda fijo (existingLot); no se piden costos de nuevo.
    this.lotCode.set(lot.lotCode);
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

  // ---------- Margen ----------

  /**
   * Campos de dinero: solo dígitos (sin flechas, letras ni símbolos). Lo que no
   * es número se quita al escribir o pegar.
   */
  protected setAmount(
    event: Event,
    field: WritableSignal<number | null>,
  ): void {
    const input = event.target as HTMLInputElement;
    const digits = input.value.replace(/\D/g, '');
    if (input.value !== digits) input.value = digits;
    field.set(digits ? Number(digits) : null);
  }

  private openNoMargin(): void {
    const product = this.product();
    const unitCost = this.unitCost();
    const salePrice = this.salePrice();
    if (!product || unitCost === null || salePrice === null) return;
    this.dialog
      .open<NoMarginDialog, NoMarginData, NoMarginChoice>(NoMarginDialog, {
        data: { productName: product.name, unitCost, salePrice },
        width: '440px',
        maxWidth: 'calc(100vw - 32px)',
        autoFocus: 'dialog',
      })
      .afterClosed()
      .subscribe((choice) => {
        if (choice === 'change-price') {
          void this.router.navigate(['/productos', product.id, 'valor'], {
            queryParams: this.isPlatformAdmin
              ? { tenantId: product.tenantId }
              : {},
          });
        }
      });
  }

  // ---------- Guardar ----------

  protected save(): void {
    const product = this.product();
    if (!product || this.sending() || this.problems().length) return;
    if (this.noMargin()) {
      // El margen solo se avisa aquí, al registrar: mientras digita, el usuario
      // puede ir llenando el costo antes que la cantidad.
      this.openNoMargin();
      return;
    }
    this.sending.set(true);
    this.error.set(null);
    const extra = Object.fromEntries(
      this.extra()
        .filter((e) => e.name.trim())
        .map((e) => [e.name.trim(), e.value.trim()]),
    );
    const existing = this.existingLot();
    const lot = this.lotCode().trim();
    const reference = this.reference().trim();
    this.api
      .receive({
        ...(this.isPlatformAdmin ? { tenantId: this.tenantId() } : {}),
        pointOfSaleId: this.pointOfSaleId(),
        productId: product.id,
        quantity: this.quantity() as number,
        entryDate: this.entryDate(),
        // Lote existente: se suma con su mismo costo por unidad. Lote nuevo: la
        // API calcula el costo por unidad con el costo del lote y los adicionales.
        ...(existing
          ? { unitCost: Number(existing.unitCost) }
          : {
              lotCost: this.lotCost() as number,
              ...(this.additionalCosts()
                ? { additionalCosts: this.additionalCosts() as number }
                : {}),
            }),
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
