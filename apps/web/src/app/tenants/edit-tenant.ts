import { apiErrorMessage, Tenant, TenantsApi } from '@org/auth';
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
import { RouterLink } from '@angular/router';
import { SkeletonCard } from '../shared/skeleton';

@Component({
  selector: 'app-edit-tenant',
  imports: [
    SkeletonCard,
    ReactiveFormsModule,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    RouterLink,
  ],
  templateUrl: './edit-tenant.html',
  styleUrl: '../users/users.scss',
})
export class EditTenant implements OnInit {
  /** Lo entrega la ruta. */
  readonly tenantId = input.required<string>();

  private readonly api = inject(TenantsApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly form = inject(FormBuilder).nonNullable.group({
    name: ['', [Validators.required, Validators.pattern(/.*\S.*/)]],
    taxId: [''],
  });
  protected readonly current = signal<Tenant | null>(null);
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
    this.api
      .get(this.tenantId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (item) => this.show(item),
        error: () => this.failed.set(true),
      });
  }

  protected save(): void {
    if (this.saving()) return;
    this.saved.set(false);
    this.error.set(null);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { name, taxId } = this.form.getRawValue();
    this.saving.set(true);
    this.api
      .update(this.tenantId(), {
        name,
        // Vacío se guarda como "sin dato".
        taxId: taxId.trim() || null,
      })
      .subscribe({
        next: (item) => {
          this.saving.set(false);
          this.show(item);
          this.saved.set(true);
        },
        error: (response: HttpErrorResponse) => {
          this.saving.set(false);
          this.error.set(
            apiErrorMessage(
              response,
              'No pudimos guardar los cambios. Intenta de nuevo.',
            ),
          );
        },
      });
  }

  private show(item: Tenant): void {
    this.current.set(item);
    this.form.reset({ name: item.name, taxId: item.taxId ?? '' });
  }
}
