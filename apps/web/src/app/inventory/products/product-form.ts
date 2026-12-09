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
import { TenantPicker } from '../tenant-picker';

const blank = (v: string) => v.trim() || undefined;

/** Crea o modifica un producto; con `productId` es edición. */
@Component({
  selector: 'app-product-form',
  imports: [
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatSlideToggleModule,
    ReactiveFormsModule,
    RouterLink,
    TenantPicker,
  ],
  templateUrl: './product-form.html',
  styleUrl: '../../users/create-user.scss',
})
export class ProductForm implements OnInit {
  /** Lo entrega la ruta; sin él, se crea. */
  readonly productId = input<string>();
  /** Comercio con el que se consulta (administrador global). */
  readonly tenantId = input<string>();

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
    unit: ['unidad'],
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

  constructor() {
    this.form.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.saved.set(false));
  }

  ngOnInit(): void {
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
        unit: blank(v.unit) ?? 'unidad',
        tracksLots: v.tracksLots,
        tracksExpiration: v.tracksExpiration,
        attributes,
      };
      this.api.updateProduct(id, changes).subscribe({
        next: (updated) => {
          this.saving.set(false);
          this.product.set(updated);
          this.saved.set(true);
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
      unit: blank(v.unit),
      tracksLots: v.tracksLots,
      tracksExpiration: v.tracksExpiration,
      attributes,
      ...(this.isPlatformAdmin ? { tenantId: this.tenant() } : {}),
    };
    this.api.createProduct(product).subscribe({
      next: (created) => {
        this.saving.set(false);
        void this.router.navigate(['/productos', created.id], {
          queryParams: this.isPlatformAdmin
            ? { tenantId: created.tenantId }
            : {},
        });
      },
      error: (e: HttpErrorResponse) => this.fail(e),
    });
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
