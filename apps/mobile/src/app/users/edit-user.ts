import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { Component, DestroyRef, inject, signal, computed } from '@angular/core';
import {
  IonBackButton,
  IonButton,
  IonButtons,
  IonCard,
  IonCardContent,
  IonContent,
  IonHeader,
  IonInput,
  IonSpinner,
  IonTitle,
  IonToggle,
  IonToolbar,
  NavController,
} from '@ionic/angular';
import {
  AuthService,
  ROLE_LABELS,
  Tenant,
  TenantsApi,
  User,
  UserChanges,
  UsersApi,
  apiErrorMessage,
  phoneValidator,
} from '@org/auth';
import { forkJoin, map, of, switchMap } from 'rxjs';
import { PickerOption, SearchableSelect } from '../shared/searchable-select';
/** Datos de un usuario, salvo la contraseña. */
@Component({
  selector: 'app-edit-user',
  imports: [
    SearchableSelect,
    ReactiveFormsModule,
    IonBackButton,
    IonButton,
    IonButtons,
    IonCard,
    IonCardContent,
    IonContent,
    IonHeader,
    IonInput,
    IonSpinner,
    IonTitle,
    IonToggle,
    IonToolbar,
  ],
  templateUrl: './edit-user.html',
  styleUrl: '../page.scss',
})
export class EditUser {
  private readonly api = inject(UsersApi);
  private readonly tenantsApi = inject(TenantsApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly navigation = inject(NavController);
  private readonly userId =
    inject(ActivatedRoute).snapshot.paramMap.get('userId') ?? '';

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
  protected readonly tenantOptions = computed<PickerOption[]>(() =>
    this.tenants().map((tenant) => ({
      value: tenant.id,
      label: tenant.name,
      searchText: [tenant.taxId],
    })),
  );
  protected readonly pointOptions = computed<PickerOption[]>(() =>
    this.points().map((point) => ({ value: point.id, label: point.name })),
  );
  protected readonly failed = signal(false);
  protected readonly saving = signal(false);
  protected readonly saved = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    this.form.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.saved.set(false));
    this.load();
  }

  protected load(): void {
    this.failed.set(false);
    this.api
      .get(this.userId)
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

  protected openPassword(): void {
    void this.navigation.navigateForward(`/usuarios/${this.userId}/contrasena`);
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
