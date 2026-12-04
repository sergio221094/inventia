import { HttpErrorResponse } from '@angular/common/http';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Component, inject, signal } from '@angular/core';
import {
  IonBackButton,
  IonButton,
  IonButtons,
  IonCard,
  IonCardContent,
  IonContent,
  IonHeader,
  IonInput,
  IonTitle,
  IonToolbar,
} from '@ionic/angular';
import { TenantsApi, apiErrorMessage } from '@org/auth';

/** Alta de un comercio. */
@Component({
  selector: 'app-create-tenant',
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
    IonTitle,
    IonToolbar,
  ],
  templateUrl: './create-tenant.html',
  styleUrl: '../page.scss',
})
export class CreateTenant {
  private readonly api = inject(TenantsApi);

  protected readonly form = inject(FormBuilder).nonNullable.group({
    name: ['', [Validators.required, Validators.pattern(/.*\S.*/)]],
    taxId: [''],
  });
  protected readonly saving = signal(false);
  protected readonly created = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);

  protected submit(): void {
    if (this.saving()) return;
    this.created.set(null);
    this.error.set(null);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { name, taxId } = this.form.getRawValue();
    this.saving.set(true);
    this.api.create({ name, ...(taxId.trim() ? { taxId } : {}) }).subscribe({
      next: (tenant) => {
        this.saving.set(false);
        this.created.set(tenant.name);
        this.form.reset();
      },
      error: (response: HttpErrorResponse) => {
        this.saving.set(false);
        this.error.set(
          apiErrorMessage(
            response,
            'No pudimos crear el comercio. Intenta de nuevo.',
          ),
        );
      },
    });
  }
}
