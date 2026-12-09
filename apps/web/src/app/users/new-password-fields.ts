import { NewPasswordGroup, PASSWORD_RULES } from '@org/auth';
import { Component, computed, input, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { startWith, switchMap } from 'rxjs';

@Component({
  selector: 'app-new-password-fields',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
  ],
  templateUrl: './new-password-fields.html',
  styleUrl: './new-password-fields.scss',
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
