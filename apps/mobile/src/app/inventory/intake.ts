import { HttpErrorResponse } from '@angular/common/http';
import { DecimalPipe } from '@angular/common';
import {
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import {
  IonBackButton,
  IonButton,
  IonButtons,
  IonCard,
  IonCardContent,
  IonChip,
  IonContent,
  IonHeader,
  IonInput,
  IonLabel,
  IonTitle,
  IonToolbar,
} from '@ionic/angular';
import {
  AuthService,
  InventoryApi,
  Lot,
  PointOfSale,
  ProductDetail,
  ProductListItem,
  ReceiptResult,
  Tenant,
  TenantsApi,
  MAX_UNIT_FIELDS,
  apiErrorMessage,
  checkUnitCodes,
  setCodeAt,
  unitSlots,
} from '@org/auth';
import {
  EMPTY,
  catchError,
  debounceTime,
  distinctUntilChanged,
  filter,
  map,
  of,
  switchMap,
  tap,
} from 'rxjs';
import { PickerOption, SearchableSelect } from '../shared/searchable-select';

/** Día de hoy en la zona del usuario (AAAA-MM-DD). */
const today = () => new Date().toLocaleDateString('sv-SE');

/**
 * Ingreso de existencias (móvil), en cascada: Comercio → Punto de venta →
 * Producto → Lote e ingreso. Misma lógica y reglas que la web. El campo de
 * producto y el de códigos por unidad aceptan la pistola lectora (Enter).
 */
@Component({
  selector: 'app-intake',
  imports: [
    DecimalPipe,
    ReactiveFormsModule,
    IonBackButton,
    IonButton,
    IonButtons,
    IonCard,
    IonCardContent,
    IonChip,
    IonContent,
    IonHeader,
    IonInput,
    IonLabel,
    IonTitle,
    IonToolbar,
    SearchableSelect,
  ],
  templateUrl: './intake.html',
  styleUrl: './intake.scss',
})
export class Intake {
  private readonly api = inject(InventoryApi);
  private readonly tenantsApi = inject(TenantsApi);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly isPlatformAdmin =
    inject(AuthService).session()?.user.role === 'platform_admin';
  private readonly sessionTenant = inject(AuthService).session()?.user.tenantId;
  private readonly scan = viewChild<IonInput>('scan');
  private readonly unitFields = viewChildren<IonInput>('unitField');

  // Pasos 1 y 2
  protected readonly tenantControl = new FormControl('', { nonNullable: true });
  protected readonly posControl = new FormControl('', { nonNullable: true });
  protected readonly tenantId = signal('');
  protected readonly pointOfSaleId = signal('');
  protected readonly tenants = signal<Tenant[]>([]);
  protected readonly points = signal<PointOfSale[]>([]);
  protected readonly tenantOptions = computed<PickerOption[]>(() =>
    this.tenants().map((t) => ({
      value: t.id,
      label: t.name,
      searchText: [t.taxId],
    })),
  );
  protected readonly pointOptions = computed<PickerOption[]>(() =>
    this.points()
      .filter((p) => p.active)
      .map((p) => ({ value: p.id, label: p.name })),
  );
  protected readonly pointName = computed(
    () => this.points().find((p) => p.id === this.pointOfSaleId())?.name ?? '',
  );

  // Paso 3
  protected readonly code = signal('');
  protected readonly suggestions = signal<ProductListItem[]>([]);
  protected readonly searching = signal(false);
  protected readonly searched = signal(false);
  protected readonly searchError = signal<string | null>(null);
  protected readonly product = signal<ProductDetail | null>(null);

  // Paso 4
  protected readonly entryDate = signal(today());
  protected readonly quantity = signal<number | null>(1);
  protected readonly unitCost = signal<number | null>(null);
  protected readonly lotCode = signal('');
  protected readonly expirationDate = signal('');
  protected readonly extra = signal<{ name: string; value: string }[]>([]);
  protected readonly reference = signal('');
  /** Se marca para ingresar el código de cada unidad (si no, solo la cantidad). */
  protected readonly useCodes = signal(false);
  protected readonly unitValues = signal<string[]>([]);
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
  protected readonly showProduct = computed(
    () => !this.needsTenant() && !!this.pointOfSaleId(),
  );
  protected readonly activeLots = computed<Lot[]>(() =>
    (this.product()?.lots ?? []).filter((lot) => lot.status === 'active'),
  );
  protected readonly total = computed(
    () => (this.quantity() ?? 0) * (this.unitCost() ?? 0),
  );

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
    const known = this.activeLots().some(
      (l) => l.lotCode === this.lotCode().trim(),
    );
    if ((cost === null || cost === undefined) && !known) {
      list.push('Indica el costo unitario del lote.');
    } else if (cost !== null && cost < 0) {
      list.push('El costo no puede ser negativo.');
    }
    return list;
  });

  constructor() {
    // Coincidencias mientras se escribe, sin botón de buscar.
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
    this.tenantControl.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((id) => {
        this.tenantId.set(id);
        this.posControl.setValue('');
        this.loadPoints();
        this.scopeChanged();
      });
    this.posControl.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((id) => {
        this.pointOfSaleId.set(id);
        this.scopeChanged();
        if (id) setTimeout(() => void this.scan()?.setFocus());
      });

    if (this.isPlatformAdmin) {
      this.tenantsApi
        .list()
        .pipe(takeUntilDestroyed())
        .subscribe((tenants) => this.tenants.set(tenants));
    } else {
      this.loadPoints();
    }
  }

  private loadPoints(): void {
    const tenant = this.isPlatformAdmin ? this.tenantId() : this.sessionTenant;
    this.points.set([]);
    if (!tenant) return;
    this.tenantsApi
      .pointsOfSale(tenant)
      .pipe(
        catchError(() => EMPTY),
        // Se llama desde un suscriptor: fuera del contexto de inyección.
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((points) => {
        this.points.set(points);
        const active = points.filter((p) => p.active);
        if (active.length === 1) this.posControl.setValue(active[0].id);
      });
  }

  // ---------- Paso 3 ----------

  protected submitCode(): void {
    const code = this.code().trim();
    if (!code || this.searching() || !this.showProduct()) return;
    this.searching.set(true);
    this.searchError.set(null);
    this.suggestions.set([]);
    const tenant = this.isPlatformAdmin ? this.tenantId() : undefined;
    const pos = this.pointOfSaleId();
    this.api.lookup(code, tenant, pos).subscribe({
      next: (product) => {
        this.searching.set(false);
        this.pick(product);
      },
      error: (response: HttpErrorResponse) => {
        if (response.status !== 404) {
          this.searching.set(false);
          this.searchError.set(
            apiErrorMessage(response, 'No pudimos buscar el producto.'),
          );
          return;
        }
        // Sin coincidencia exacta: con un solo resultado se elige; si no, quedan las opciones.
        this.searching.set(false);
        const only = this.suggestions();
        if (only.length === 1) this.pickItem(only[0]);
      },
    });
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
      return;
    }
    this.resetForm();
    this.product.set(product);
    this.code.set('');
    this.result.set(null);
  }

  private scopeChanged(): void {
    this.product.set(null);
    this.suggestions.set([]);
    this.searchError.set(null);
    this.result.set(null);
    this.resetForm();
  }

  protected cancel(): void {
    this.product.set(null);
    this.resetForm();
    setTimeout(() => void this.scan()?.setFocus());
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

  // ---------- Paso 4 ----------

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

  protected asNumber(value: unknown): number | null {
    return value === '' || value === null || value === undefined
      ? null
      : Number(value);
  }

  // ---------- Códigos por unidad ----------

  protected toggleCodes(on: boolean): void {
    this.useCodes.set(on);
    if (on) setTimeout(() => void this.unitFields()[0]?.setFocus());
  }

  protected setCode(index: number, value: string): void {
    this.unitValues.update((values) => setCodeAt(values, index, value));
  }

  protected codeAt(index: number): string {
    return this.unitValues()[index] ?? '';
  }

  protected isDuplicate(index: number): boolean {
    const code = this.codeAt(index).trim();
    return !!code && this.codeCheck().duplicates.includes(code);
  }

  /** Enter (lo envía la pistola al terminar cada código): pasa al siguiente campo. */
  protected nextField(index: number): void {
    const next = this.unitFields()[index + 1];
    if (next) void next.setFocus();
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
        ...(this.useCodes() ? { unitBarcodes: this.codeCheck().codes } : {}),
      })
      .subscribe({
        next: (result) => {
          this.sending.set(false);
          this.result.set(result);
          this.product.set(null);
          this.resetForm();
          setTimeout(() => void this.scan()?.setFocus());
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
}
