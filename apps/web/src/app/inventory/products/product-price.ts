import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  OnInit,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  FormBuilder,
  FormGroupDirective,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { RouterLink } from '@angular/router';
import { InventoryApi, PriceChange, Product, apiErrorMessage } from '@org/auth';
import { forkJoin } from 'rxjs';
import { SkeletonCard } from '../../shared/skeleton';

/**
 * Cambio del valor de venta, aislado de «Modificar producto»: cada cambio queda
 * en el historial con el valor anterior, quién lo hizo y cuándo.
 */
@Component({
  selector: 'app-product-price',
  imports: [
    SkeletonCard,
    DatePipe,
    DecimalPipe,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    ReactiveFormsModule,
    RouterLink,
  ],
  templateUrl: './product-price.html',
  styleUrl: './product-price.scss',
  // Formulario e historial lado a lado: usa el ancho de los listados.
  host: { class: 'page-wide' },
})
export class ProductPrice implements OnInit {
  readonly productId = input.required<string>();
  /** Comercio con el que se consulta (administrador global). */
  readonly tenantId = input<string>();

  private readonly api = inject(InventoryApi);
  private readonly destroyRef = inject(DestroyRef);

  /** Directiva del <form>: guarda el estado «enviado» que decide si se ven los errores. */
  private readonly formDirective = viewChild(FormGroupDirective);

  protected readonly form = inject(FormBuilder).nonNullable.group({
    salePrice: [
      null as number | null,
      [
        Validators.required,
        Validators.min(0.01),
        Validators.pattern(/^\d+(\.\d{1,2})?$/),
      ],
    ],
    reason: ['', Validators.maxLength(200)],
  });

  protected readonly product = signal<Product | null>(null);
  protected readonly history = signal<PriceChange[]>([]);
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
    this.failed.set(false);
    const id = this.productId();
    forkJoin({
      product: this.api.product(id),
      history: this.api.priceHistory(id),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ product, history }) => {
          this.product.set(product);
          this.history.set(history);
        },
        error: () => this.failed.set(true),
      });
  }

  /** Variación porcentual frente al valor anterior; nula en el primero. */
  protected change(entry: PriceChange): number | null {
    if (entry.previousPrice === null) return null;
    const before = Number(entry.previousPrice);
    return before ? ((Number(entry.salePrice) - before) / before) * 100 : null;
  }

  /** Iniciales para el avatar de quien hizo el cambio. */
  protected initials(name: string): string {
    return name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0].toUpperCase())
      .join('');
  }

  protected submit(): void {
    if (this.saving()) return;
    this.error.set(null);
    this.saved.set(false);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { salePrice, reason } = this.form.getRawValue();
    this.saving.set(true);
    this.api
      .changePrice(this.productId(), Number(salePrice), reason.trim())
      .subscribe({
        next: (product) => {
          this.saving.set(false);
          this.product.set(product);
          // resetForm() limpia también el estado «enviado»: así el campo vacío
          // no se pinta como error tras guardar. Emite valueChanges (que borra
          // «guardado»), por eso se marca después.
          const empty = { salePrice: null, reason: '' };
          const directive = this.formDirective();
          if (directive) directive.resetForm(empty);
          else this.form.reset(empty);
          this.saved.set(true);
          this.api
            .priceHistory(this.productId())
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe((history) => this.history.set(history));
        },
        error: (response: HttpErrorResponse) => {
          this.saving.set(false);
          this.error.set(
            apiErrorMessage(
              response,
              'No pudimos cambiar el valor de venta. Intenta de nuevo.',
            ),
          );
        },
      });
  }
}
