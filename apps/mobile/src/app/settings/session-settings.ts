import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule } from '@angular/forms';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import {
  IonBackButton,
  IonButton,
  IonButtons,
  IonCard,
  IonCardContent,
  IonContent,
  IonHeader,
  IonSpinner,
  IonTitle,
  IonToolbar,
  NavController,
} from '@ionic/angular';
import {
  AuthService,
  SessionSettingsService,
  apiErrorMessage,
  idleForm,
} from '@org/auth';
import { IdleFields } from './idle-fields';

/** Configuración general del cierre por inactividad. */
@Component({
  selector: 'app-session-settings',
  imports: [
    ReactiveFormsModule,
    IdleFields,
    IonBackButton,
    IonButton,
    IonButtons,
    IonCard,
    IonCardContent,
    IonContent,
    IonHeader,
    IonSpinner,
    IonTitle,
    IonToolbar,
  ],
  templateUrl: './session-settings.html',
  styleUrl: '../page.scss',
})
export class SessionSettingsPage {
  private readonly settings = inject(SessionSettingsService);
  private readonly navigation = inject(NavController);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly scope =
    inject(AuthService).session()?.user.role === 'tenant_admin'
      ? 'Se aplica a ti y a los vendedores de tu comercio, salvo a quienes tengan una configuración personalizada.'
      : 'Se aplica a los administradores globales que no tengan una configuración personalizada.';
  protected readonly idle = idleForm();
  protected readonly state = signal<'loading' | 'ready' | 'failed'>('loading');
  protected readonly personalized = signal(false);
  protected readonly saving = signal(false);
  protected readonly saved = signal(false);
  protected readonly error = signal('');

  constructor() {
    this.idle.group.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      this.saved.set(false);
      this.error.set('');
    });
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    this.settings
      .general()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (general) => {
          this.idle.show(general);
          this.personalized.set(general.personalized);
          this.state.set('ready');
        },
        error: () => this.state.set('failed'),
      });
  }

  protected save(): void {
    if (this.saving()) return;
    if (this.idle.group.invalid) {
      this.idle.group.markAllAsTouched();
      return;
    }
    this.saving.set(true);
    this.saved.set(false);
    this.error.set('');
    this.settings.saveGeneral(this.idle.value()).subscribe({
      next: (settings) => {
        this.idle.show(settings);
        this.saving.set(false);
        this.saved.set(true);
      },
      error: (response: HttpErrorResponse) => {
        this.saving.set(false);
        this.error.set(
          apiErrorMessage(
            response,
            'No pudimos guardar la configuración. Intenta de nuevo.',
          ),
        );
      },
    });
  }

  protected openUsers(): void {
    void this.navigation.navigateForward('/configuracion/sesion/usuarios');
  }
}
