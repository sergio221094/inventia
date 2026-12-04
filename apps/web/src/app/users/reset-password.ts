import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  OnInit,
  inject,
  input,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormGroupDirective, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { RouterLink } from '@angular/router';
import { apiErrorMessage } from '../shared/api-error';
import { newPasswordGroup } from './new-password';
import { NewPasswordFields } from './new-password-fields';
import { User, UsersApi } from './users-api';

@Component({
  selector: 'app-reset-password',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatCardModule,
    NewPasswordFields,
    RouterLink,
  ],
  templateUrl: './reset-password.html',
  styleUrl: './users.scss',
})
export class ResetPassword implements OnInit {
  /** Lo entrega la ruta. */
  readonly userId = input.required<string>();

  private readonly api = inject(UsersApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly form = newPasswordGroup();
  protected readonly user = signal<User | null>(null);
  protected readonly failed = signal(false);
  protected readonly saving = signal(false);
  protected readonly saved = signal(false);
  protected readonly error = signal<string | null>(null);

  ngOnInit(): void {
    this.load();
  }

  protected load(): void {
    this.failed.set(false);
    this.api
      .get(this.userId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (user) => this.user.set(user),
        error: () => this.failed.set(true),
      });
  }

  protected submit(formView: FormGroupDirective): void {
    if (this.saving()) return;
    this.saved.set(false);
    this.error.set(null);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.saving.set(true);
    this.api
      .resetPassword(this.userId(), this.form.getRawValue().password)
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.saved.set(true);
          formView.resetForm();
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
