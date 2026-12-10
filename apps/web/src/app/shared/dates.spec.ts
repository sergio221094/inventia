import { TestBed } from '@angular/core/testing';
import { DateAdapter, MAT_DATE_FORMATS } from '@angular/material/core';
import { fromIsoDate, provideSpanishDates, toIsoDate } from './dates';

describe('fechas en español', () => {
  const setup = () => {
    TestBed.configureTestingModule({ providers: provideSpanishDates() });
    return {
      adapter: TestBed.inject(DateAdapter<Date>),
      formats: TestBed.inject(MAT_DATE_FORMATS),
    };
  };

  it('lee lo escrito como día/mes/año, no como mes/día', () => {
    const { adapter } = setup();
    const date = adapter.parse('10/12/2026', null) as Date;
    expect([date.getDate(), date.getMonth() + 1, date.getFullYear()]).toEqual([
      10, 12, 2026,
    ]);
    expect(toIsoDate(adapter.parse('1-3-2027', null))).toBe('2027-03-01');
    expect(adapter.parse('', null)).toBeNull();
  });

  it('rechaza fechas que no existen o texto que no es fecha', () => {
    const { adapter } = setup();
    for (const text of ['31/02/2027', '12/2026', 'mañana']) {
      expect(adapter.isValid(adapter.parse(text, null) as Date)).toBe(false);
    }
  });

  it('muestra la fecha en el campo como dd/mm/aaaa', () => {
    const { adapter, formats } = setup();
    expect(
      adapter.format(new Date(2027, 2, 1), formats.display.dateInput),
    ).toBe('01/03/2027');
  });

  it('convierte entre Date local y texto AAAA-MM-DD sin correrse de día', () => {
    expect(toIsoDate(fromIsoDate('2027-03-01'))).toBe('2027-03-01');
    expect(fromIsoDate('no-es-fecha')).toBeNull();
    expect(toIsoDate(null)).toBe('');
  });
});
