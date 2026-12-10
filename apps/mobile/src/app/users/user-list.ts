import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import {
  IonButton,
  IonButtons,
  IonCard,
  IonCardContent,
  IonContent,
  IonHeader,
  IonMenuButton,
  IonSearchbar,
  IonSpinner,
  IonTitle,
  IonToolbar,
  NavController,
  ViewWillEnter,
} from '@ionic/angular';
import {
  AuthService,
  ROLE_LABELS,
  Tenant,
  TenantsApi,
  User,
  UsersApi,
  filterByName,
  manageableRoles,
  formatPhone,
} from '@org/auth';
import { forkJoin, of } from 'rxjs';
/** Usuarios que el administrador puede gestionar. */
@Component({
  selector: 'app-user-list',
  imports: [
    IonButton,
    IonButtons,
    IonCard,
    IonCardContent,
    IonContent,
    IonHeader,
    IonMenuButton,
    IonSearchbar,
    IonSpinner,
    IonTitle,
    IonToolbar,
  ],
  templateUrl: './user-list.html',
  styleUrl: '../page.scss',
})
export class UserList implements ViewWillEnter {
  private readonly api = inject(UsersApi);
  private readonly tenantsApi = inject(TenantsApi);
  private readonly auth = inject(AuthService);
  private readonly navigation = inject(NavController);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly roleLabels = ROLE_LABELS;
  protected readonly formatPhone = formatPhone;
  protected readonly search = signal('');
  protected readonly users = signal<User[] | null>(null);
  protected readonly state = signal<'loading' | 'ready' | 'failed'>('loading');
  private readonly tenants = signal<Tenant[]>([]);
  protected readonly results = computed(() =>
    filterByName(this.users() ?? [], this.search()),
  );

  /** Ionic conserva la pantalla: al volver se traen los cambios. */
  ionViewWillEnter(): void {
    this.load();
  }

  protected tenantName(id: string | null) {
    return this.tenants().find((tenant) => tenant.id === id)?.name;
  }

  protected load(): void {
    if (!this.users()) this.state.set('loading');
    const role = this.auth.session()?.user.role;
    const allowed: string[] = manageableRoles(role);
    forkJoin({
      users: this.api.list(),
      tenants: role === 'platform_admin' ? this.tenantsApi.list() : of([]),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ users, tenants }) => {
          this.tenants.set(tenants);
          this.users.set(
            users
              .filter((user) => allowed.includes(user.role))
              .sort((a, b) => a.fullName.localeCompare(b.fullName, 'es')),
          );
          this.state.set('ready');
        },
        error: () => this.state.set('failed'),
      });
  }

  protected open(path: string): void {
    void this.navigation.navigateForward(`/usuarios/${path}`);
  }
}
