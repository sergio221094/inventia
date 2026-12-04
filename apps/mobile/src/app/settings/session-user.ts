import { ActivatedRoute } from '@angular/router';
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
} from '@ionic/angular';
import {
  SessionSettingsService,
  UserSessionSettings,
  apiErrorMessage,
  idleForm,
} from '@org/auth';
import { Observable } from 'rxjs';
import { IdleFields } from './idle-fields';

/** Cierre de sesión de un usuario en particular. */
@Component({
  selector: 'app-session-user',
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
  templateUrl: './session-user.html',
  styleUrl: '../page.scss',
})
export class SessionUser {
  private readonly settings = inject(SessionSettingsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly userId =
    inject(ActivatedRoute).snapshot.paramMap.get('userId') ?? '';

  protected readonly idle = idleForm();
  protected readonly user = signal<UserSessionSettings | null>(null);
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
      .user(this.userId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (user) => {
          this.show(user);
          this.state.set('ready');
        },
        error: () => this.state.set('failed'),
      });
  }

  protected save(): void {
    if (this.idle.group.invalid) {
      this.idle.group.markAllAsTouched();
      return;
    }
    this.send(
      this.settings.saveUser(this.userId, this.idle.value()),
      'Configuración guardada.',
    );
  }

  protected reset(): void {
    this.send(
      this.settings.resetUser(this.userId),
      'Ahora usa la configuración general.',
    );
  }

  private send(request: Observable<UserSessionSettings>, done: string): void {
    if (this.saving()) return;
    this.saving.set(true);
    this.message.set('');
    this.error.set('');
    request.subscribe({
      next: (user) => {
        this.saving.set(false);
        this.show(user);
        this.message.set(done);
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

  private show(user: UserSessionSettings): void {
    this.user.set(user);
    this.idle.show(user);
  }
}
