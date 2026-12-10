import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  computed,
  effect,
  OnInit,
  inject,
  input,
  signal,
} from '@angular/core';
import {
  takeUntilDestroyed,
  toObservable,
  toSignal,
} from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { Router, RouterLink } from '@angular/router';
import {
  AuthService,
  InventoryApi,
  NewProduct,
  Product,
  ProductChanges,
  apiErrorMessage,
} from '@org/auth';
import { Observable, catchError, of, switchMap, tap } from 'rxjs';
import { MatSelectModule } from '@angular/material/select';
import { NEW_UNIT, unitOptions } from './units';
import { TenantPicker } from '../tenant-picker';
import { ImageChange, ImageField } from './image/image-field';
import { SkeletonCard } from '../../shared/skeleton';

const blank = (v: string) => v.trim() || undefined;

/** Crea o modifica un producto; con `productId` es edición. */
@Component({
  selector: 'app-product-form',
  imports: [
    SkeletonCard,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatSlideToggleModule,
    ReactiveFormsModule,
    RouterLink,
    TenantPicker,
    ImageField,
  ],
  templateUrl: './product-form.html',
  styleUrl: '../../users/create-user.scss',
})
export class ProductForm implements OnInit {
  /** Lo entrega la ruta; sin él, se crea. */
  readonly productId = input<string>();
  /** Comercio con el que se consulta (administrador global). */
  readonly tenantId = input<string>();
  /** `fallo`: se creó el producto pero no se pudo subir la imagen. */
  readonly imagen = input<string>();

  private readonly api = inject(InventoryApi);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly isPlatformAdmin =
    inject(AuthService).session()?.user.role === 'platform_admin';
  protected readonly tenant = signal('');

  protected readonly form = inject(FormBuilder).nonNullable.group({
    sku: ['', [Validators.required, Validators.maxLength(64)]],
    name: ['', [Validators.required, Validators.pattern(/.*\S.*/)]],
    barcode: ['', Validators.maxLength(64)],
    description: [''],
    unit: ['unidad', Validators.required],
    // Solo activo con «+ Agregar nueva unidad».
    newUnit: [
      { value: '', disabled: true },
      [
        Validators.required,
        Validators.pattern(/.*\S.*/),
        Validators.maxLength(20),
      ],
    ],
    // Solo al crear; después se cambia en su propia pantalla para dejar historial.
    salePrice: [
      null as number | null,
      [
        Validators.required,
        Validators.min(0.01),
        Validators.pattern(/^\d+(\.\d{1,2})?$/),
      ],
    ],
    tracksLots: [false],
    tracksExpiration: [false],
  });

  /** Características base como pares nombre/valor. */
  protected readonly attributes = signal<{ name: string; value: string }[]>([]);
  protected readonly product = signal<Product | null>(null);
  protected readonly loading = signal(false);
  protected readonly failed = signal(false);
  protected readonly saving = signal(false);
  protected readonly saved = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly newUnitValue = NEW_UNIT;
  /** Unidades que ya usa el comercio (se suman a las comunes). */
  private readonly tenantUnits = signal<string[]>([]);
  private readonly unitValue = toSignal(this.form.controls.unit.valueChanges, {
    initialValue: this.form.controls.unit.value,
  });
  protected readonly units = computed(() =>
    unitOptions(this.tenantUnits(), this.product()?.unit),
  );
  protected readonly addingUnit = computed(() => this.unitValue() === NEW_UNIT);
  /** Imagen nueva o quitada, pendiente hasta guardar. */
  protected readonly imageChange = signal<ImageChange>(null);
  protected readonly imageSrc = computed(() => {
    const path = this.product()?.image?.url;
    return path ? this.api.imageSrc(path) : null;
  });

  constructor() {
    // El campo de unidad nueva solo cuenta (y se valida) si se eligió esa opción.
    effect(() => {
      const control = this.form.controls.newUnit;
      if (this.addingUnit()) control.enable({ emitEvent: false });
      else control.disable({ emitEvent: false });
    });
    // Unidades del comercio: el del producto al modificar o el elegido al crear.
    toObservable(
      computed(() =>
        this.isPlatformAdmin ? (this.product()?.tenantId ?? this.tenant()) : '',
      ),
    )
      .pipe(
        switchMap((tenantId) =>
          this.isPlatformAdmin && !tenantId
            ? of([])
            : this.api
                .units(tenantId || undefined)
                .pipe(catchError(() => of([] as string[]))),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((units) => this.tenantUnits.set(units));
    this.form.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.saved.set(false));
  }

  ngOnInit(): void {
    // Al modificar, el valor de venta no se edita aquí.
    if (this.productId()) this.form.controls.salePrice.disable();
    if (this.imagen() === 'fallo') {
      this.error.set(
        'El producto se creó, pero no pudimos guardar la imagen. Agrégala de nuevo.',
      );
    }
    this.load();
  }

  protected load(): void {
    const id = this.productId();
    if (!id) return;
    this.loading.set(true);
    this.failed.set(false);
    this.api
      .product(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (detail) => {
          this.loading.set(false);
          this.show(detail);
        },
        error: () => {
          this.loading.set(false);
          this.failed.set(true);
        },
      });
  }

  protected addAttribute(): void {
    this.attributes.update((list) => [...list, { name: '', value: '' }]);
  }

  protected setAttribute(index: number, key: 'name' | 'value', text: string) {
    this.attributes.update((list) =>
      list.map((item, i) => (i === index ? { ...item, [key]: text } : item)),
    );
    this.saved.set(false);
  }

  protected removeAttribute(index: number): void {
    this.attributes.update((list) => list.filter((_, i) => i !== index));
  }

  protected submit(): void {
    if (this.saving()) return;
    this.error.set(null);
    this.saved.set(false);
    if (
      this.form.invalid ||
      (!this.productId() && this.isPlatformAdmin && !this.tenant())
    ) {
      this.form.markAllAsTouched();
      if (this.isPlatformAdmin && !this.tenant() && !this.productId()) {
        this.error.set('Selecciona el comercio.');
      }
      return;
    }
    const v = this.form.getRawValue();
    const unit = v.unit === NEW_UNIT ? v.newUnit.trim() : v.unit;
    const attributes = Object.fromEntries(
      this.attributes()
        .filter((a) => a.name.trim())
        .map((a) => [a.name.trim(), a.value.trim()]),
    );
    this.saving.set(true);

    const id = this.productId();
    if (id) {
      const changes: ProductChanges = {
        sku: v.sku.trim(),
        name: v.name.trim(),
        barcode: blank(v.barcode) ?? null,
        description: blank(v.description) ?? null,
        unit,
        tracksLots: v.tracksLots,
        tracksExpiration: v.tracksExpiration,
        attributes,
      };
      this.api.updateProduct(id, changes).subscribe({
        next: (updated) => {
          this.product.set(updated);
          this.saveImage(updated).subscribe({
            next: (withImage) => {
              this.saving.set(false);
              this.product.set(withImage);
              // Una unidad nueva ya es una opción más de la lista.
              if (this.addingUnit()) {
                this.form.controls.unit.setValue(withImage.unit);
              }
              this.saved.set(true);
            },
            error: (e: HttpErrorResponse) => this.imageFailed(e),
          });
        },
        error: (e: HttpErrorResponse) => this.fail(e),
      });
      return;
    }

    const product: NewProduct = {
      sku: v.sku.trim(),
      name: v.name.trim(),
      barcode: blank(v.barcode),
      description: blank(v.description),
      unit,
      tracksLots: v.tracksLots,
      tracksExpiration: v.tracksExpiration,
      attributes,
      salePrice: Number(v.salePrice),
      ...(this.isPlatformAdmin ? { tenantId: this.tenant() } : {}),
    };
    this.api.createProduct(product).subscribe({
      next: (created) => {
        const queryParams = this.isPlatformAdmin
          ? { tenantId: created.tenantId }
          : {};
        this.saveImage(created).subscribe({
          next: () => {
            this.saving.set(false);
            void this.router.navigate(['/productos', created.id], {
              queryParams,
            });
          },
          // El producto ya existe: se sigue en su edición para reintentar la imagen.
          error: () => {
            this.saving.set(false);
            void this.router.navigate(['/productos', created.id, 'editar'], {
              queryParams: { ...queryParams, imagen: 'fallo' },
            });
          },
        });
      },
      error: (e: HttpErrorResponse) => this.fail(e),
    });
  }

  /** Aplica el cambio de imagen pendiente; sin cambio, devuelve el producto tal cual. */
  private saveImage(product: Product): Observable<Product> {
    const change = this.imageChange();
    if (!change) return of(product);
    const request =
      change.kind === 'set'
        ? this.api.uploadImage(
            product.id,
            change.image.full,
            change.image.thumb,
          )
        : this.api.removeImage(product.id);
    return request.pipe(
      tap(() => {
        if (change.kind === 'set') URL.revokeObjectURL(change.image.previewUrl);
        this.imageChange.set(null);
      }),
    );
  }

  private imageFailed(response: HttpErrorResponse): void {
    this.saving.set(false);
    this.error.set(
      apiErrorMessage(
        response,
        'Los datos se guardaron, pero no pudimos guardar la imagen. Intenta de nuevo.',
      ),
    );
  }

  private fail(response: HttpErrorResponse): void {
    this.saving.set(false);
    this.error.set(
      apiErrorMessage(
        response,
        'No pudimos guardar el producto. Intenta de nuevo.',
      ),
    );
  }

  private show(product: Product): void {
    this.product.set(product);
    this.form.reset({
      sku: product.sku,
      name: product.name,
      barcode: product.barcode ?? '',
      description: product.description ?? '',
      unit: product.unit,
      salePrice: null,
      tracksLots: product.tracksLots,
      tracksExpiration: product.tracksExpiration,
    });
    this.attributes.set(
      Object.entries(product.attributes ?? {}).map(([name, value]) => ({
        name,
        value: String(value),
      })),
    );
  }
}
