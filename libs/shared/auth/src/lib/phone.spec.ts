import { FormControl } from '@angular/forms';
import { describe, expect, it } from 'vitest';
import { formatPhone, normalizePhone, phoneValidator } from './phone';

describe('teléfono', () => {
  it('normaliza quitando espacios, guiones, puntos y paréntesis', () => {
    expect(normalizePhone('+57 (300) 123-45.67')).toBe('+573001234567');
    expect(normalizePhone('604 444 5555')).toBe('6044445555');
  });

  it('valida de 7 a 15 dígitos con + opcional; lo vacío lo decide required', () => {
    const check = (value: string) => phoneValidator(new FormControl(value));
    expect(check('300 123 4567')).toBeNull();
    expect(check('+57 300 123 4567')).toBeNull();
    expect(check('4445555')).toBeNull();
    expect(check('')).toBeNull();
    expect(check('123')).toEqual({ phone: true });
    expect(check('300-ABC-4567')).toEqual({ phone: true });
    expect(check('1234567890123456')).toEqual({ phone: true });
  });

  it('muestra los celulares colombianos agrupados y lo demás tal cual', () => {
    expect(formatPhone('3001234567')).toBe('300 123 4567');
    expect(formatPhone('+573001234567')).toBe('+57 300 123 4567');
    expect(formatPhone('6044445555')).toBe('6044445555');
    expect(formatPhone(null)).toBe('');
  });
});
