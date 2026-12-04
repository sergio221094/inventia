import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { RouterLink } from '@angular/router';
import { AuthService, ROLE_LABELS } from '@org/auth';
import { forkJoin, of } from 'rxjs';
import { ListHeader } from '../shared/list-header';
import { filterByName } from '../shared/search';
import { Tenant, TenantsApi } from '../tenants/tenants-api';
import { User, UsersApi, manageableRoles } from './users-api';

@Component({
  selector: 'app-user-list',
  imports: [
    ListHeader,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    RouterLink,
  ],
  templateUrl: './user-list.html',
  styleUrl: './users.scss',
})
export class UserList {
  private readonly api = inject(UsersApi);
  private readonly tenantsApi = inject(TenantsApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly role = inject(AuthService).session()?.user.role;

  protected readonly roleLabels = ROLE_LABELS;
  protected readonly search = signal('');
  protected readonly users = signal<User[] | null>(null);
  protected readonly failed = signal(false);
  private readonly tenants = signal<Tenant[]>([]);

  protected readonly results = computed(() =>
    filterByName(this.users() ?? [], this.search()),
  );

  constructor() {
    this.load();
  }

  protected tenantName(id: string | null) {
    return this.role === 'platform_admin'
      ? this.tenants().find((tenant) => tenant.id === id)?.name
      : undefined;
  }

  protected load(): void {
    this.failed.set(false);
    const allowed: string[] = manageableRoles(this.role);
    forkJoin({
      users: this.api.list(),
      tenants: this.role === 'platform_admin' ? this.tenantsApi.list() : of([]),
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
        },
        error: () => this.failed.set(true),
      });
  }
}
