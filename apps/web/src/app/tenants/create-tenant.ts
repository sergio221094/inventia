import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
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
import { apiErrorMessage } from '../shared/api-error';
import { TenantsApi } from './tenants-api';

@Component({
  selector: 'app-create-tenant',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    RouterLink,
  ],
  templateUrl: './create-tenant.html',
  styleUrl: '../users/users.scss',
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

  protected submit(formView: FormGroupDirective): void {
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
        formView.resetForm();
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
