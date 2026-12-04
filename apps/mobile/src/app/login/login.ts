import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import {
  IonButton,
  IonContent,
  IonInput,
  IonInputPasswordToggle,
  IonSpinner,
  NavController,
} from '@ionic/angular';
import { AuthService, LoginError, Session, toLoginError } from '@org/auth';
import { Observable } from 'rxjs';

@Component({
  selector: 'app-login',
  imports: [
    ReactiveFormsModule,
    IonButton,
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
  private readonly builder = inject(FormBuilder).nonNullable;

  protected readonly form = this.builder.group({
    username: ['', [Validators.required, Validators.maxLength(50)]],
    password: ['', [Validators.required, Validators.maxLength(128)]],
  });
  protected readonly pinForm = this.builder.group({
    pin: ['', [Validators.required, Validators.pattern(/^\d{4}$/)]],
  });

  protected readonly knownUser = signal(this.auth.knownUser());
  protected readonly firstName = computed(
    () => this.knownUser()?.fullName.trim().split(/\s+/)[0],
  );
  protected readonly hasPin = signal(false);
  /** Con PIN activo se puede optar por la contraseña. */
  protected readonly usePin = signal(false);
  protected readonly expired = signal(false);
  protected readonly loading = signal(false);
  protected readonly error = signal<LoginError | null>(null);

  constructor() {
    this.reset();
  }

  protected togglePin(): void {
    this.usePin.set(!this.usePin());
    this.error.set(null);
    this.pinForm.reset();
    this.form.controls.password.reset();
  }

  protected useAnotherAccount(): void {
    this.auth.forgetKnownUser();
    this.reset();
  }

  protected submit(): void {
    const { username, password } = this.form.getRawValue();
    this.send(this.form, () => this.auth.login(username, password));
  }

  protected submitPin(): void {
    const { pin } = this.pinForm.getRawValue();
    this.send(this.pinForm, () => this.auth.loginWithDevicePin(pin));
  }

  private send(
    form: { invalid: boolean; markAllAsTouched(): void },
    request: () => Observable<Session>,
  ): void {
    if (this.loading()) return;
    if (form.invalid) {
      form.markAllAsTouched();
      return;
    }
    this.loading.set(true);
    this.error.set(null);
    this.expired.set(false);
    request().subscribe({
      next: () => void this.navigation.navigateRoot('/'),
      error: (response: HttpErrorResponse) => {
        this.loading.set(false);
        this.error.set(toLoginError(response));
        this.pinForm.reset();
        this.hasPin.set(this.auth.hasDevicePin());
        if (!this.hasPin()) this.usePin.set(false);
      },
    });
  }

  private reset(): void {
    const known = this.auth.knownUser();
    this.knownUser.set(known);
    this.hasPin.set(this.auth.hasDevicePin());
    this.usePin.set(this.hasPin());
    this.expired.set(this.auth.expiredByInactivity());
    this.loading.set(false);
    this.error.set(null);
    this.pinForm.reset();
    this.form.reset({ username: known?.username ?? '', password: '' });
  }
}
