import {
  AbstractControl,
  FormControl,
  FormGroup,
  ValidationErrors,
  Validators,
} from '@angular/forms';

/** Criterios mínimos; la API los vuelve a validar. */
export const PASSWORD_RULES = [
  { label: 'Mínimo 8 caracteres', met: (value: string) => value.length >= 8 },
  {
    label: 'Al menos una mayúscula',
    met: (value: string) => /\p{Lu}/u.test(value),
  },
  { label: 'Al menos un número', met: (value: string) => /\d/.test(value) },
];

const strong = ({ value }: AbstractControl): ValidationErrors | null =>
  PASSWORD_RULES.every((rule) => rule.met(value)) ? null : { weak: true };

/** Contraseña nueva escrita dos veces. */
export function newPasswordGroup() {
  const password = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, strong],
  });
  const confirmation = new FormControl('', {
    nonNullable: true,
    validators: [
      Validators.required,
      ({ value }) => (value === password.value ? null : { mismatch: true }),
    ],
  });
  password.valueChanges.subscribe(() => confirmation.updateValueAndValidity());
  return new FormGroup({ password, confirmation });
}

export type NewPasswordGroup = ReturnType<typeof newPasswordGroup>;
