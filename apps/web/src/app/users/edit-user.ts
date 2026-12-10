import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  inject,
  input,
  signal,
  OnInit,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { RouterLink } from '@angular/router';
import {
  AuthService,
  ROLE_LABELS,
  apiErrorMessage,
  filterBy,
  User,
  UserChanges,
  UsersApi,
  Tenant,
  TenantsApi,
  phoneValidator,
} from '@org/auth';
import { forkJoin, map, of, switchMap } from 'rxjs';
import { SelectSearch } from '../shared/select-search';
import { SkeletonCard } from '../shared/skeleton';

/** Datos de un usuario, salvo la contraseña. */
@Component({
  selector: 'app-edit-user',
  imports: [
    SkeletonCard,
    ReactiveFormsModule,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatSlideToggleModule,
    RouterLink,
    SelectSearch,
  ],
  templateUrl: './edit-user.html',
  styleUrl: './users.scss',
})
export class EditUser implements OnInit {
  /** Lo entrega la ruta. */
  readonly userId = input.required<string>();

  private readonly api = inject(UsersApi);
  private readonly tenantsApi = inject(TenantsApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly isPlatformAdmin =
    inject(AuthService).session()?.user.role === 'platform_admin';
  protected readonly roleLabels = ROLE_LABELS;
  protected readonly form = inject(FormBuilder).nonNullable.group({
    fullName: ['', [Validators.required, Validators.pattern(/.*\S.*/)]],
    phone: ['', [Validators.required, phoneValidator]],
    username: [
      '',
      [Validators.required, Validators.pattern(/^[A-Za-z0-9._-]{3,50}$/)],
    ],
    active: [true],
    tenantId: [''],
    pointOfSaleIds: [[] as string[]],
  });

  protected readonly user = signal<User | null>(null);
  protected readonly tenants = signal<Tenant[]>([]);
  protected readonly points = signal<{ id: string; name: string }[]>([]);
  /** Texto de los buscadores dentro de los selectores. */
  protected readonly tenantQuery = signal('');
  protected readonly pointQuery = signal('');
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
      .get(this.userId())
      .pipe(
        switchMap((user) =>
          forkJoin({
            user: of(user),
            tenants: this.isPlatformAdmin ? this.tenantsApi.list() : of([]),
            points:
              user.role === 'seller' && user.tenantId
                ? this.tenantsApi.pointsOfSale(user.tenantId).pipe(
                    // Se conservan las ya asignadas aunque estén inactivas.
                    map((points) =>
                      points.filter(
                        (point) =>
                          point.active ||
                          user.pointsOfSale.some(({ id }) => id === point.id),
                      ),
                    ),
                  )
                : of([]),
          }),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: ({ user, tenants, points }) => {
          this.tenants.set(tenants);
          this.points.set(points);
          this.show(user);
        },
        error: () => this.failed.set(true),
      });
  }

  protected tenantName(id: string | null) {
    return this.tenants().find((tenant) => tenant.id === id)?.name;
  }

  /**
   * Comercios que coinciden con la búsqueda. El ya elegido se conserva aunque
   * no coincida: si no, el selector quedaría en blanco.
   */
  protected visibleTenants(): Tenant[] {
    const selected = this.form.controls.tenantId.value;
    const query = this.tenantQuery();
    return this.tenants().filter(
      (tenant) =>
        tenant.id === selected ||
        filterBy([tenant], query, (item) => [item.name, item.taxId]).length > 0,
    );
  }

  protected visiblePoints(): { id: string; name: string }[] {
    const selected = this.form.controls.pointOfSaleIds.value;
    const query = this.pointQuery();
    return this.points().filter(
      (point) =>
        selected.includes(point.id) ||
        filterBy([point], query, (item) => [item.name]).length > 0,
    );
  }

  protected save(): void {
    const user = this.user();
    if (!user || this.saving()) return;
    this.saved.set(false);
    this.error.set(null);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { tenantId, pointOfSaleIds, ...data } = this.form.getRawValue();
    const changes: UserChanges = {
      ...data,
      ...(tenantId !== user.tenantId ? { tenantId } : {}),
      ...(user.role === 'seller' ? { pointOfSaleIds } : {}),
    };
    this.saving.set(true);
    this.api.update(user.id, changes).subscribe({
      next: (updated) => {
        this.saving.set(false);
        this.show(updated);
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

  private show(user: User): void {
    this.user.set(user);
    this.form.reset({
      fullName: user.fullName,
      // Usuarios anteriores al campo: vacío, y el formulario pide completarlo.
      phone: user.phone ?? '',
      username: user.username,
      active: user.active,
      tenantId: user.tenantId ?? '',
      pointOfSaleIds: user.pointsOfSale.map((point) => point.id),
    });
  }
}
