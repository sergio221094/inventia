import { Component, input, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule } from '@angular/forms';
import { IonButton, IonInput } from '@ionic/angular';
import { NewPasswordGroup, PASSWORD_RULES } from '@org/auth';
import { startWith, switchMap } from 'rxjs';

/** Contraseña nueva escrita dos veces, con sus requisitos a la vista. */
@Component({
  selector: 'app-new-password-fields',
  imports: [ReactiveFormsModule, IonButton, IonInput],
  template: `
    <div [formGroup]="group()">
      <ion-input
        formControlName="password"
        [type]="visible() ? 'text' : 'password'"
        label="Contraseña"
        labelPlacement="floating"
        fill="outline"
        autocomplete="new-password"
        [maxlength]="128"
        errorText="La contraseña no cumple los requisitos."
      />
      <ul aria-label="Requisitos de la contraseña">
        @for (rule of rules; track rule.label) {
          <li [class.met]="rule.met(value())">
            <span aria-hidden="true">{{ rule.met(value()) ? '✓' : '○' }}</span>
            {{ rule.label }}
          </li>
        }
      </ul>
      <ion-input
        formControlName="confirmation"
        [type]="visible() ? 'text' : 'password'"
        label="Confirmar contraseña"
        labelPlacement="floating"
        fill="outline"
        autocomplete="new-password"
        [maxlength]="128"
        errorText="Las contraseñas no coinciden."
      />
      <ion-button
        fill="clear"
        size="small"
        [attr.aria-pressed]="visible()"
        (click)="visible.set(!visible())"
      >
        {{ visible() ? 'Ocultar contraseñas' : 'Mostrar contraseñas' }}
      </ion-button>
    </div>
  `,
  styles: `
    div {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    ion-input {
      --border-radius: 8px;
      min-height: 56px;
    }
    ion-button {
      align-self: flex-start;
      margin: 0;
      text-transform: none;
    }
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
      font-size: 0.875rem;
      line-height: 1.7;
    }
    .met {
      color: var(--ion-color-success);
    }
  `,
})
export class NewPasswordFields {
  readonly group = input.required<NewPasswordGroup>();

  protected readonly rules = PASSWORD_RULES;
  protected readonly visible = signal(false);
  protected readonly value = toSignal(
    toObservable(this.group).pipe(
      switchMap(({ controls: { password } }) =>
        password.valueChanges.pipe(startWith(password.value)),
      ),
    ),
    { initialValue: '' },
  );
}
