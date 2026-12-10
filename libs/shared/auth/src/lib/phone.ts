import type { AbstractControl, ValidationErrors } from '@angular/forms';

/** Lo que se guarda: 7 a 15 dígitos, con «+» opcional al inicio (como la API). */
export const PHONE_PATTERN = /^\+?\d{7,15}$/;

/** Quita espacios, guiones, puntos y paréntesis: «(300) 123-4567» → «3001234567». */
export function normalizePhone(value: string): string {
  return value.replace(/[\s().-]/g, '');
}

/** Validador de formulario: el número, ya normalizado, debe cumplir el patrón. */
export function phoneValidator(
  control: AbstractControl<string>,
): ValidationErrors | null {
  const value = control.value?.trim();
  if (!value) return null; // de lo vacío se encarga Validators.required
  return PHONE_PATTERN.test(normalizePhone(value)) ? null : { phone: true };
}

/**
 * Para mostrar: celular colombiano de 10 dígitos como «300 123 4567» (con «+57»
 * si lo trae); cualquier otro número se muestra tal como se guardó.
 */
export function formatPhone(phone: string | null | undefined): string {
  if (!phone) return '';
  const match = /^(\+57)?(3\d{2})(\d{3})(\d{4})$/.exec(phone);
  if (!match) return phone;
  const [, country, a, b, c] = match;
  return `${country ? `${country} ` : ''}${a} ${b} ${c}`;
}
