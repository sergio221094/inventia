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
import { Tenant, TenantsApi, apiErrorMessage, filterBy } from '@org/auth';
import { confirmSuspension } from '../confirm-suspension';

/** Comercios, con búsqueda, modificación y suspensión. */
@Component({
  selector: 'app-tenant-list',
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
  templateUrl: './tenant-list.html',
  styleUrl: '../page.scss',
})
export class TenantList implements ViewWillEnter {
  private readonly api = inject(TenantsApi);
  private readonly alerts = inject(AlertController);
  private readonly navigation = inject(NavController);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly search = signal('');
  protected readonly tenants = signal<Tenant[] | null>(null);
  protected readonly state = signal<'loading' | 'ready' | 'failed'>('loading');
  protected readonly busy = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly results = computed(() =>
    filterBy(this.tenants() ?? [], this.search(), (item) => [
      item.name,
      item.taxId,
    ]),
  );

  /** Ionic conserva la pantalla: al volver se traen los cambios. */
  ionViewWillEnter(): void {
    this.load();
  }

  protected load(): void {
    if (!this.tenants()) this.state.set('loading');
    this.api
      .list()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (items) => {
          this.tenants.set(items);
          this.state.set('ready');
        },
        error: () => this.state.set('failed'),
      });
  }

  protected create(): void {
    void this.navigation.navigateForward('/comercios/listado/nuevo');
  }

  protected edit(id: string): void {
    void this.navigation.navigateForward(`/comercios/listado/${id}`);
  }

  protected async toggle(item: Tenant): Promise<void> {
    if (this.busy()) return;
    const suspend = !(item.status === 'suspended');
    if (
      suspend &&
      !(await confirmSuspension(
        this.alerts,
        item.name,
        'Sus usuarios no podrán ingresar mientras esté suspendido. ¿Continuar?',
      ))
    ) {
      return;
    }
    this.busy.set(item.id);
    this.error.set(null);
    this.api.setStatus(item.id, suspend ? 'suspended' : 'active').subscribe({
      next: (updated) => {
        this.busy.set(null);
        this.tenants.update(
          (all) =>
            all?.map((one) => (one.id === updated.id ? updated : one)) ?? null,
        );
      },
      error: (response: HttpErrorResponse) => {
        this.busy.set(null);
        this.error.set(
          apiErrorMessage(
            response,
            'No pudimos cambiar el estado del comercio.',
          ),
        );
      },
    });
  }
}
