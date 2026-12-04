import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, inject, signal } from '@angular/core';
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
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { apiErrorMessage } from '../shared/api-error';
import { Tenant, TenantsApi } from '../tenants/tenants-api';

@Component({
  selector: 'app-create-point-of-sale',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    RouterLink,
  ],
  templateUrl: './create-point-of-sale.html',
  styleUrl: './create-point-of-sale.scss',
})
export class CreatePointOfSale {
  private readonly api = inject(TenantsApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly form = inject(FormBuilder).nonNullable.group({
    tenantId: ['', Validators.required],
    name: ['', [Validators.required, Validators.pattern(/.*\S.*/)]],
    address: [''],
  });

  protected readonly tenants = signal<Tenant[] | null>(null);
  protected readonly tenantsFailed = signal(false);
  protected readonly saving = signal(false);
  protected readonly created = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);

  constructor() {
    this.loadTenants();
  }

  protected loadTenants(): void {
    this.tenantsFailed.set(false);
    this.api
      .list()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (tenants) => this.tenants.set(tenants),
        error: () => this.tenantsFailed.set(true),
      });
  }

  protected submit(formView: FormGroupDirective): void {
    if (this.saving()) return;
    this.created.set(null);
    this.error.set(null);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { tenantId, name, address } = this.form.getRawValue();
    this.saving.set(true);
    this.api
      .createPointOfSale(tenantId, {
        name,
        ...(address.trim() ? { address } : {}),
      })
      .subscribe({
        next: (pointOfSale) => {
          this.saving.set(false);
          this.created.set(pointOfSale.name);
          // El comercio se conserva para crear varios puntos seguidos.
          formView.resetForm({ tenantId });
        },
        error: (response: HttpErrorResponse) => {
          this.saving.set(false);
          this.error.set(
            apiErrorMessage(
              response,
              'No pudimos crear el punto de venta. Intenta de nuevo.',
            ),
          );
        },
      });
  }
}
