import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule } from '@angular/forms';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import {
  AlertController,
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
} from '@ionic/angular';
import { SessionSettingsService, apiErrorMessage, idleForm } from '@org/auth';
import { Observable } from 'rxjs';
import { IdleFields } from './idle-fields';

/** Cambio masivo del cierre de sesión. */
@Component({
  selector: 'app-session-all',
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
  templateUrl: './session-all.html',
  styleUrl: '../page.scss',
})
export class SessionAll {
  private readonly settings = inject(SessionSettingsService);
  private readonly alerts = inject(AlertController);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly idle = idleForm();
  /** Cuántos usuarios alcanza el cambio. */
  protected readonly total = signal(0);
  protected readonly state = signal<'loading' | 'ready' | 'failed'>('loading');
  protected readonly saving = signal(false);
  protected readonly message = signal('');
  protected readonly error = signal('');

  constructor() {
    this.idle.group.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      this.message.set('');
      this.error.set('');
    });
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    this.settings
      .users()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (users) => {
          this.total.set(users.length);
          this.state.set('ready');
        },
        error: () => this.state.set('failed'),
      });
  }

  protected apply(): Promise<void> | void {
    if (this.idle.group.invalid) {
      this.idle.group.markAllAsTouched();
      return;
    }
    const value = this.idle.value();
    return this.confirm(
      `Se reemplazará la configuración de todos los usuarios del listado (${this.total()}).`,
      this.settings.saveAllUsers(value),
      'Configuración aplicada a todos.',
    );
  }

  protected reset(): Promise<void> {
    return this.confirm(
      `Se quitará la configuración personalizada de todos los usuarios del listado (${this.total()}).`,
      this.settings.resetAllUsers(),
      'Todos usan ahora la configuración general.',
    );
  }

  /** Siempre pide confirmación: reemplaza las personalizadas. */
  private async confirm(
    message: string,
    request: Observable<unknown>,
    done: string,
  ): Promise<void> {
    if (this.saving()) return;
    this.message.set('');
    this.error.set('');
    const alert = await this.alerts.create({
      header: '¿Continuar?',
      message,
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        { text: 'Confirmar', role: 'confirm' },
      ],
    });
    await alert.present();
    if ((await alert.onDidDismiss()).role !== 'confirm') return;

    this.saving.set(true);
    request.subscribe({
      next: () => {
        this.saving.set(false);
        this.message.set(done);
      },
      error: (response: HttpErrorResponse) => {
        this.saving.set(false);
        this.error.set(
          apiErrorMessage(
            response,
            'No pudimos aplicar el cambio. Intenta de nuevo.',
          ),
        );
      },
    });
  }
}
