import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import {
  AlertController,
  IonBackButton,
  IonButton,
  IonButtons,
  IonCard,
  IonCardContent,
  IonContent,
  IonHeader,
  IonSearchbar,
  IonSpinner,
  IonTitle,
  IonToolbar,
  NavController,
  ViewWillEnter,
} from '@ionic/angular';
import {
  PointOfSaleWithTenant,
  TenantsApi,
  apiErrorMessage,
  filterBy,
} from '@org/auth';
import { confirmSuspension } from '../confirm-suspension';

/** Puntos de venta, con búsqueda, modificación y suspensión. */
@Component({
  selector: 'app-point-of-sale-list',
  imports: [
    IonBackButton,
    IonButton,
    IonButtons,
    IonCard,
    IonCardContent,
    IonContent,
    IonHeader,
    IonSearchbar,
    IonSpinner,
    IonTitle,
    IonToolbar,
  ],
  templateUrl: './point-of-sale-list.html',
  styleUrl: '../page.scss',
})
export class PointOfSaleList implements ViewWillEnter {
  private readonly api = inject(TenantsApi);
  private readonly alerts = inject(AlertController);
  private readonly navigation = inject(NavController);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly search = signal('');
  protected readonly points = signal<PointOfSaleWithTenant[] | null>(null);
  protected readonly state = signal<'loading' | 'ready' | 'failed'>('loading');
  protected readonly busy = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly results = computed(() =>
    filterBy(this.points() ?? [], this.search(), (item) => [
      item.name,
      item.tenantName,
    ]),
  );

  /** Ionic conserva la pantalla: al volver se traen los cambios. */
  ionViewWillEnter(): void {
    this.load();
  }

  protected load(): void {
    if (!this.points()) this.state.set('loading');
    this.api
      .allPointsOfSale()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (items) => {
          this.points.set(items);
          this.state.set('ready');
        },
        error: () => this.state.set('failed'),
      });
  }

  protected create(): void {
    void this.navigation.navigateForward('/comercios/puntos-de-venta/nuevo');
  }

  protected edit(id: string): void {
    void this.navigation.navigateForward(`/comercios/puntos-de-venta/${id}`);
  }

  protected async toggle(item: PointOfSaleWithTenant): Promise<void> {
    if (this.busy()) return;
    const suspend = !!item.active;
    if (
      suspend &&
      !(await confirmSuspension(
        this.alerts,
        item.name,
        'Dejará de mostrarse a sus vendedores y no podrá asignarse. ¿Continuar?',
      ))
    ) {
      return;
    }
    this.busy.set(item.id);
    this.error.set(null);
    this.api.updatePointOfSale(item.id, { active: !suspend }).subscribe({
      next: (updated) => {
        this.busy.set(null);
        this.points.update(
          (all) =>
            all?.map((one) => (one.id === updated.id ? updated : one)) ?? null,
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
