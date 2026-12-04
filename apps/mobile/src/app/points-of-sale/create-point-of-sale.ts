import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import {
  IonBackButton,
  IonButton,
  IonButtons,
  IonCard,
  IonCardContent,
  IonContent,
  IonHeader,
  IonInput,
  IonSelect,
  IonSelectOption,
  IonTitle,
  IonToolbar,
} from '@ionic/angular';
import { Tenant, TenantsApi, apiErrorMessage } from '@org/auth';

/** Alta de un punto de venta. */
@Component({
  selector: 'app-create-point-of-sale',
  imports: [
    ReactiveFormsModule,
    IonBackButton,
    IonButton,
    IonButtons,
    IonCard,
    IonCardContent,
    IonContent,
    IonHeader,
    IonInput,
    IonSelect,
    IonSelectOption,
    IonTitle,
    IonToolbar,
  ],
  templateUrl: './create-point-of-sale.html',
  styleUrl: '../page.scss',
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

  protected submit(): void {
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
          this.form.reset({ tenantId });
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
