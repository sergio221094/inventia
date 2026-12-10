import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import {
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
  ROLE_LABELS,
  SessionSettingsService,
  UserSessionSettings,
  filterByName,
  formatPhone,
} from '@org/auth';

/** Usuarios cuyo cierre de sesión se puede configurar. */
@Component({
  selector: 'app-session-users',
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
  templateUrl: './session-users.html',
  styleUrl: '../page.scss',
})
export class SessionUsers implements ViewWillEnter {
  private readonly settings = inject(SessionSettingsService);
  private readonly navigation = inject(NavController);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly roleLabels = ROLE_LABELS;
  protected readonly formatPhone = formatPhone;
  protected readonly search = signal('');
  protected readonly users = signal<UserSessionSettings[] | null>(null);
  protected readonly state = signal<'loading' | 'ready' | 'failed'>('loading');
  protected readonly results = computed(() =>
    filterByName(this.users() ?? [], this.search()),
  );

  /** Ionic conserva la pantalla: al volver se traen los cambios. */
  ionViewWillEnter(): void {
    this.load();
  }

  protected load(): void {
    if (!this.users()) this.state.set('loading');
    this.settings
      .users()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (users) => {
          this.users.set(users);
          this.state.set('ready');
        },
        error: () => this.state.set('failed'),
      });
  }

  protected open(path: string): void {
    void this.navigation.navigateForward(`/configuracion/sesion/${path}`);
  }
}
