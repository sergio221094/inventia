import {
  filterBy,
  apiErrorMessage,
  PointOfSaleWithTenant,
  TenantsApi,
} from '@org/auth';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { RouterLink } from '@angular/router';
import { ListHeader } from '../shared/list-header';
import { SuspendButton } from '../shared/suspend-button';
import { SkeletonList } from '../shared/skeleton';

@Component({
  selector: 'app-point-of-sale-list',
  imports: [
    SkeletonList,
    ListHeader,
    SuspendButton,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    RouterLink,
  ],
  templateUrl: './point-of-sale-list.html',
  styleUrl: '../users/users.scss',
  host: { class: 'page-wide' },
})
export class PointOfSaleList {
  private readonly api = inject(TenantsApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly search = signal('');
  protected readonly points = signal<PointOfSaleWithTenant[] | null>(null);
  protected readonly failed = signal(false);
  protected readonly busy = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly results = computed(() =>
    filterBy(this.points() ?? [], this.search(), (point) => [
      point.name,
      point.tenantName,
    ]),
  );

  constructor() {
    this.load();
  }

  protected load(): void {
    this.failed.set(false);
    this.api
      .allPointsOfSale()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (points) => this.points.set(points),
        error: () => this.failed.set(true),
      });
  }

  protected suspend(id: string, suspend: boolean): void {
    if (this.busy()) return;
    this.busy.set(id);
    this.error.set(null);
    this.api.updatePointOfSale(id, { active: !suspend }).subscribe({
      next: (updated) => {
        this.busy.set(null);
        this.points.update(
          (items) =>
            items?.map((item) => (item.id === updated.id ? updated : item)) ??
            null,
        );
      },
      error: (response: HttpErrorResponse) => {
        this.busy.set(null);
        this.error.set(
          apiErrorMessage(
            response,
            'No pudimos cambiar el estado del punto de venta.',
          ),
        );
      },
    });
  }
}
