import { Component, input, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { startWith, switchMap } from 'rxjs';
import { NewPasswordGroup, PASSWORD_RULES } from './new-password';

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
}
