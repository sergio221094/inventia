import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import {
  IonBackButton,
  IonButton,
  IonButtons,
  IonCard,
  IonCardContent,
  IonContent,
  IonHeader,
  IonInput,
  IonInputPasswordToggle,
  IonSpinner,
  IonTitle,
  IonToolbar,
} from '@ionic/angular';
import { AuthService, toLoginError } from '@org/auth';

const PIN = [Validators.required, Validators.pattern(/^\d{4}$/)];

/** PIN de acceso en este teléfono. */
@Component({
  selector: 'app-pin-settings',
  imports: [
    ReactiveFormsModule,
    IonBackButton,
    IonButton,
    IonButtons,
    IonCard,
    IonCardContent,
    IonContent,
    IonHeader,
    IonInput,
    IonInputPasswordToggle,
    IonSpinner,
    IonTitle,
    IonToolbar,
  ],
  templateUrl: './pin-settings.html',
  styleUrl: '../page.scss',
})
export class PinSettings {
  private readonly auth = inject(AuthService);

  protected readonly form = inject(FormBuilder).nonNullable.group({
    pin: ['', PIN],
    confirmation: ['', PIN],
    password: ['', [Validators.required, Validators.maxLength(128)]],
  });

  protected readonly hasPin = signal(this.auth.hasDevicePin());
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly done = signal('');

  protected save(): void {
    if (this.saving()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { pin, confirmation, password } = this.form.getRawValue();
    if (pin !== confirmation) {
      this.done.set('');
      this.error.set('Los PIN no coinciden.');
      return;
    }
    this.start();
    this.auth.enableDevicePin(password, pin).subscribe({
      next: () => {
        this.finish('PIN guardado. Úsalo la próxima vez que ingreses.');
        this.form.reset();
      },
      error: (response: HttpErrorResponse) => this.fail(response),
    });
  }

  protected disable(): void {
    if (this.saving()) return;
    this.start();
    this.auth.disableDevicePin().subscribe({
      next: () => this.finish('PIN desactivado.'),
      error: (response: HttpErrorResponse) => this.fail(response),
    });
  }

  private start(): void {
    this.saving.set(true);
    this.error.set('');
    this.done.set('');
  }

  private finish(message: string): void {
    this.saving.set(false);
    this.hasPin.set(this.auth.hasDevicePin());
    this.done.set(message);
  }

  private fail(response: HttpErrorResponse): void {
    this.saving.set(false);
    this.error.set(toLoginError(response).message);
  }
}
