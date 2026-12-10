import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { RouterLink } from '@angular/router';
import {
  ROLE_LABELS,
  SessionSettingsService,
  UserSessionSettings,
  filterByName,
  formatPhone,
} from '@org/auth';
import { ApplyToAll } from './apply-to-all';
import { SkeletonList } from '../shared/skeleton';

@Component({
  selector: 'app-settings-users',
  imports: [
    SkeletonList,
    ApplyToAll,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    RouterLink,
  ],
  templateUrl: './settings-users.html',
  styleUrl: '../users/users.scss',
  host: { class: 'page-wide' },
})
export class SettingsUsers {
  private readonly settings = inject(SessionSettingsService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly roleLabels = ROLE_LABELS;
  protected readonly formatPhone = formatPhone;
  protected readonly search = signal('');
  protected readonly users = signal<UserSessionSettings[] | null>(null);
  protected readonly failed = signal(false);
  protected readonly results = computed(() =>
    filterByName(this.users() ?? [], this.search()),
  );

  constructor() {
    this.load();
  }

  protected load(): void {
    this.failed.set(false);
    this.settings
      .users()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (users) => this.users.set(users),
        error: () => this.failed.set(true),
      });
  }
}
