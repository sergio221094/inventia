import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal, viewChild } from '@angular/core';
import {
  FormBuilder,
  FormGroupDirective,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router } from '@angular/router';
import { AuthService, LoginError, toLoginError } from '@org/auth';

@Component({
  selector: 'app-login',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressSpinnerModule,
  ],
  templateUrl: './login.html',
  styleUrl: './login.scss',
})
export class Login {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  /** Con usuario conocido solo se pide la contraseña. */
  protected readonly knownUser = signal(this.auth.knownUser());
  protected readonly firstName = computed(
    () => this.knownUser()?.fullName.trim().split(/\s+/)[0],
  );
  private readonly formDirective = viewChild.required(FormGroupDirective);

  protected readonly form = inject(FormBuilder).nonNullable.group({
    username: [
      this.knownUser()?.username ?? '',
      [Validators.required, Validators.maxLength(50)],
    ],
    password: ['', [Validators.required, Validators.maxLength(128)]],
  });

  protected readonly expired = signal(this.auth.expiredByInactivity());
  protected readonly loading = signal(false);
  protected readonly showPassword = signal(false);
  protected readonly capsLock = signal(false);
  protected readonly error = signal<LoginError | null>(null);

  protected checkCapsLock(event: KeyboardEvent): void {
    // El autocompletado emite eventos que no son de teclado.
    this.capsLock.set(event.getModifierState?.('CapsLock') ?? false);
  }

  protected useAnotherAccount(): void {
    this.auth.forgetKnownUser();
    this.knownUser.set(null);
    this.error.set(null);
    this.expired.set(false);
    this.showPassword.set(false);
    // Se reinicia también el envío, para no marcar errores en campos vacíos.
    this.formDirective().resetForm({ username: '', password: '' });
  }

  protected submit(): void {
    if (this.loading()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { username, password } = this.form.getRawValue();
    this.loading.set(true);
    this.error.set(null);
    this.expired.set(false);
    this.auth.login(username, password).subscribe({
      next: () => void this.router.navigateByUrl('/'),
      error: (response: HttpErrorResponse) => {
        this.loading.set(false);
        this.error.set(toLoginError(response));
      },
    });
  }
}
