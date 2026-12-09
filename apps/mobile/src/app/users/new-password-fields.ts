import { Component, computed, input, signal } from '@angular/core';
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
            <span aria-hidden="true">✓</span>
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
      <ul aria-label="Coincidencia de las contraseñas">
        <li [class.met]="matches()">
          <span aria-hidden="true">✓</span>
          Las contraseñas coinciden
        </li>
      </ul>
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
      gap: 20px;
    }
    ion-button {
      align-self: flex-start;
      margin: 0;
      text-transform: none;
    }
    ul {
      display: grid;
      gap: 8px;
      margin: -8px 0 0;
      padding: 14px 16px;
      border-radius: 12px;
      background: #f8fafc;
      list-style: none;
      font-size: 0.875rem;
      color: var(--inv-text-muted);
    }
    li {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    li > span {
      display: grid;
      flex: none;
      place-items: center;
      width: 20px;
      height: 20px;
      border-radius: 50%;
      background: #e2e8f0;
      color: transparent;
      font-size: 0.7rem;
      font-weight: 700;
    }
    .met {
      color: var(--inv-success-strong);
      font-weight: 500;
    }
    .met > span {
      background: var(--inv-success);
      color: #fff;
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
  private readonly confirmation = toSignal(
    toObservable(this.group).pipe(
      switchMap(({ controls: { confirmation } }) =>
        confirmation.valueChanges.pipe(startWith(confirmation.value)),
      ),
    ),
    { initialValue: '' },
  );
  /** La confirmación está escrita y es igual a la contraseña. */
  protected readonly matches = computed(
    () => this.confirmation() !== '' && this.confirmation() === this.value(),
  );
}
