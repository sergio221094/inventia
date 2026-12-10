import { Injectable, Provider } from '@angular/core';
import {
  DateAdapter,
  MAT_DATE_FORMATS,
  MAT_DATE_LOCALE,
  NativeDateAdapter,
} from '@angular/material/core';

/**
 * Fechas en formato colombiano (dd/mm/aaaa). El adaptador nativo de Material
 * interpreta lo escrito con `Date.parse`, que lee «10/12/2026» como 12 de
 * octubre; este lo lee como día/mes/año.
 */
@Injectable()
export class SpanishDateAdapter extends NativeDateAdapter {
  override parse(value: unknown, parseFormat?: unknown): Date | null {
    if (typeof value === 'string') {
      const text = value.trim();
      if (!text) return null;
      const match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text);
      if (!match) return this.invalid();
      const [, day, month, year] = match.map(Number);
      const date = new Date(year, month - 1, day);
      // Rechaza fechas que no existen (31/02/2027 no pasa a marzo).
      return date.getMonth() === month - 1 && date.getDate() === day
        ? date
        : this.invalid();
    }
    return super.parse(value, parseFormat);
  }

  override format(date: Date, displayFormat: object): string {
    // En el campo: siempre dd/mm/aaaa, con ceros, igual a como se escribe.
    if (displayFormat === DATE_INPUT) {
      const pad = (n: number) => String(n).padStart(2, '0');
      return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
    }
    return super.format(date, displayFormat);
  }
}

const DATE_INPUT = { year: 'numeric', month: '2-digit', day: '2-digit' };

/** Proveedores del selector de fecha de Material para toda la app. */
export function provideSpanishDates(): Provider[] {
  return [
    { provide: MAT_DATE_LOCALE, useValue: 'es-CO' },
    { provide: DateAdapter, useClass: SpanishDateAdapter },
    {
      provide: MAT_DATE_FORMATS,
      useValue: {
        parse: { dateInput: DATE_INPUT },
        display: {
          dateInput: DATE_INPUT,
          monthYearLabel: { year: 'numeric', month: 'short' },
          dateA11yLabel: { year: 'numeric', month: 'long', day: 'numeric' },
          monthYearA11yLabel: { year: 'numeric', month: 'long' },
        },
      },
    },
  ];
}

/** «2027-03-01» → Date local (el formulario guarda las fechas como texto ISO). */
export function fromIsoDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? new Date(+match[1], +match[2] - 1, +match[3]) : null;
}

/** Date local → «2027-03-01»; vacío si no hay fecha válida. */
export function toIsoDate(date: Date | null): string {
  if (!date || isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
