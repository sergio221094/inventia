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
import { AuthService, ROLE_LABELS } from '@org/auth';
import {
  EMPTY,
  Subject,
  catchError,
  distinctUntilChanged,
  switchMap,
} from 'rxjs';
import { apiErrorMessage } from '../shared/api-error';
import { PointOfSale, Tenant, TenantsApi } from '../tenants/tenants-api';
import { newPasswordGroup } from './new-password';
import { NewPasswordFields } from './new-password-fields';
import { ManagedRole, UsersApi, manageableRoles } from './users-api';

@Component({
  selector: 'app-create-user',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    NewPasswordFields,
    RouterLink,
  ],
  templateUrl: './create-user.html',
  styleUrl: './create-user.scss',
})
export class CreateUser {
  private readonly users = inject(UsersApi);
  private readonly tenantsApi = inject(TenantsApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly user = inject(AuthService).session()?.user;
  private readonly pointsRequest = new Subject<string>();

  /**
   * El administrador global elige rol y comercio. El administrador de comercio
   * solo crea vendedores en el suyo, así que no ve esos campos.
   */
  protected readonly isPlatformAdmin = this.user?.role === 'platform_admin';
  protected readonly roles = manageableRoles(this.user?.role);
  protected readonly roleLabels = ROLE_LABELS;

  protected readonly form = inject(FormBuilder).nonNullable.group({
    role: [
      (this.isPlatformAdmin ? '' : 'seller') as ManagedRole | '',
      Validators.required,
    ],
    tenantId: ['', this.isPlatformAdmin ? Validators.required : []],
    fullName: ['', [Validators.required, Validators.pattern(/.*\S.*/)]],
    username: [
      '',
      [Validators.required, Validators.pattern(/^[A-Za-z0-9._-]{3,50}$/)],
    ],
    credentials: newPasswordGroup(),
    pointOfSaleIds: [[] as string[]],
  });

  protected readonly tenants = signal<Tenant[] | null>(null);
  protected readonly tenantsFailed = signal(false);
  /** Puntos de venta activos del comercio; nulo mientras no se conocen. */
  protected readonly points = signal<PointOfSale[] | null>(null);
  protected readonly pointsFailed = signal(false);
  protected readonly saving = signal(false);
  protected readonly created = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);

  constructor() {
    // switchMap: al cambiar de comercio se descarta la consulta anterior.
    this.pointsRequest
      .pipe(
        switchMap((tenantId) => {
          this.points.set(null);
          this.pointsFailed.set(false);
          if (!tenantId) return EMPTY;
          return this.tenantsApi.pointsOfSale(tenantId).pipe(
            catchError(() => {
              this.pointsFailed.set(true);
              return EMPTY;
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((points) =>
        this.points.set(points.filter((point) => point.active)),
      );
    this.form.controls.tenantId.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed())
      .subscribe(() => {
        this.form.controls.pointOfSaleIds.setValue([]);
        this.loadPoints();
      });

    if (this.isPlatformAdmin) this.loadTenants();
    else this.loadPoints();
  }

  protected loadPoints(): void {
    this.pointsRequest.next(
      this.isPlatformAdmin
        ? this.form.controls.tenantId.value
        : (this.user?.tenantId ?? ''),
    );
  }

  protected loadTenants(): void {
    this.tenantsFailed.set(false);
    this.tenantsApi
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
    const { role, tenantId, pointOfSaleIds, credentials, ...data } =
      this.form.getRawValue();
    if (this.form.invalid || !role) {
      this.form.markAllAsTouched();
      return;
    }
    this.saving.set(true);
    this.users
      .create({
        ...data,
        password: credentials.password,
        role,
        ...(this.isPlatformAdmin ? { tenantId } : {}),
        ...(role === 'seller' && pointOfSaleIds.length
          ? { pointOfSaleIds }
          : {}),
      })
      .subscribe({
        next: (user) => {
          this.saving.set(false);
          this.created.set(user.username);
          // Rol y comercio se conservan para crear varios usuarios seguidos.
          formView.resetForm({ role, tenantId });
        },
        error: (response: HttpErrorResponse) => {
          this.saving.set(false);
          this.error.set(
            apiErrorMessage(
              response,
              'No pudimos crear el usuario. Intenta de nuevo.',
            ),
          );
        },
      });
  }
}
