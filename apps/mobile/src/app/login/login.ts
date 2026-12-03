import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import {
  IonButton,
  IonCheckbox,
  IonContent,
  IonInput,
  IonInputPasswordToggle,
  IonSpinner,
  NavController,
} from '@ionic/angular';
import { AuthService, LoginError, toLoginError } from '@org/auth';

@Component({
  selector: 'app-login',
  imports: [
    ReactiveFormsModule,
    IonButton,
    IonCheckbox,
    IonContent,
    IonInput,
    IonInputPasswordToggle,
    IonSpinner,
  ],
  templateUrl: './login.html',
  styleUrl: './login.scss',
})
export class Login {
  private readonly auth = inject(AuthService);
  private readonly navigation = inject(NavController);

  protected readonly form = inject(FormBuilder).nonNullable.group({
    username: ['', [Validators.required, Validators.maxLength(50)]],
    password: ['', [Validators.required, Validators.maxLength(128)]],
    // En el teléfono lo habitual es seguir dentro al volver a abrir la app.
    remember: [true],
  });

  protected readonly loading = signal(false);
  protected readonly error = signal<LoginError | null>(null);

  protected submit(): void {
    if (this.loading()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { username, password, remember } = this.form.getRawValue();
    this.loading.set(true);
    this.error.set(null);
    this.auth.login(username, password, remember).subscribe({
      next: () => void this.navigation.navigateRoot('/'),
      error: (response: HttpErrorResponse) => {
        this.loading.set(false);
        this.error.set(toLoginError(response));
      },
    });
  }
}
