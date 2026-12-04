import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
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
import { User, UsersApi, apiErrorMessage, newPasswordGroup } from '@org/auth';
import { NewPasswordFields } from './new-password-fields';
/** Contraseña nueva para otro usuario. */
@Component({
  selector: 'app-reset-password',
  imports: [
    ReactiveFormsModule,
    NewPasswordFields,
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
  templateUrl: './reset-password.html',
  styleUrl: '../page.scss',
})
export class ResetPassword {
  private readonly api = inject(UsersApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly userId =
    inject(ActivatedRoute).snapshot.paramMap.get('userId') ?? '';

  protected readonly form = newPasswordGroup();
  protected readonly user = signal<User | null>(null);
  protected readonly failed = signal(false);
  protected readonly saving = signal(false);
  protected readonly saved = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    this.load();
  }

  protected load(): void {
    this.failed.set(false);
    this.api
      .get(this.userId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (user) => this.user.set(user),
        error: () => this.failed.set(true),
      });
  }

  protected submit(): void {
    if (this.saving()) return;
    this.saved.set(false);
    this.error.set(null);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.saving.set(true);
    this.api
      .resetPassword(this.userId, this.form.getRawValue().password)
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.saved.set(true);
          this.form.reset();
        },
        error: (response: HttpErrorResponse) => {
          this.saving.set(false);
          this.error.set(
            apiErrorMessage(
              response,
              'No pudimos cambiar la contraseña. Intenta de nuevo.',
            ),
          );
        },
      });
  }
}
