import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { SessionSettingsService, UserSessionSettings } from '@org/auth';
import { apiErrorMessage } from '../shared/api-error';
import { IdleFields } from './idle-fields';
import { idleForm } from './idle-form';

/** Cambio masivo. Siempre pide confirmación: reemplaza las personalizadas. */
@Component({
  selector: 'app-apply-to-all',
  imports: [ReactiveFormsModule, MatButtonModule, MatCardModule, IdleFields],
  templateUrl: './apply-to-all.html',
  styleUrl: '../users/users.scss',
})
export class ApplyToAll {
  /** Cuántos usuarios alcanza el cambio. */
  readonly total = input.required<number>();
  readonly applied = output<UserSessionSettings[]>();

  private readonly settings = inject(SessionSettingsService);

  protected readonly idle = idleForm();
  protected readonly pending = signal<'apply' | 'reset' | null>(null);
  protected readonly saving = signal(false);
  protected readonly message = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);

  constructor() {
    this.idle.group.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      // Lo que se confirma debe ser lo que se ve.
      this.pending.set(null);
      this.message.set(null);
      this.error.set(null);
    });
  }

  protected ask(action: 'apply' | 'reset'): void {
    this.message.set(null);
    this.error.set(null);
    if (action === 'apply' && this.idle.group.invalid) {
      this.idle.group.markAllAsTouched();
      return;
    }
    this.pending.set(action);
  }

  protected confirm(): void {
    const action = this.pending();
    if (!action || this.saving()) return;
    this.saving.set(true);
    const request =
      action === 'apply'
        ? this.settings.saveAllUsers(this.idle.group.getRawValue())
        : this.settings.resetAllUsers();
    request.subscribe({
      next: (users) => {
        this.saving.set(false);
        this.pending.set(null);
        this.message.set(
          action === 'apply'
            ? 'Configuración aplicada a todos.'
            : 'Todos usan ahora la configuración general.',
        );
        this.applied.emit(users);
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
