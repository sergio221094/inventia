import { describe, expect, it } from 'vitest';
import {
  MAX_UNIT_FIELDS,
  checkUnitCodes,
  setCodeAt,
  unitSlots,
} from './unit-codes';

describe('códigos por unidad', () => {
  it('hay un campo por cada unidad del ingreso', () => {
    expect(unitSlots(3)).toEqual([0, 1, 2]);
    expect(unitSlots(0)).toEqual([]);
    expect(unitSlots(null)).toEqual([]);
    expect(unitSlots(2.5)).toEqual([]);
  });

  it('limita los campos para no congelar la pantalla', () => {
    expect(unitSlots(100000)).toHaveLength(MAX_UNIT_FIELDS);
  });

  it('cuenta los campos vacíos', () => {
    expect(checkUnitCodes(['A', '', '  '], 3)).toMatchObject({
      codes: ['A', '', ''],
      missing: 2,
      duplicates: [],
    });
  });

  it('detecta repetidos (ignorando espacios) sin contar los vacíos', () => {
    const check = checkUnitCodes(['A', ' A ', '', ''], 4);
    expect(check.duplicates).toEqual(['A']);
    expect(check.missing).toBe(2);
  });

  it('ignora lo que sobra si la cantidad bajó', () => {
    expect(checkUnitCodes(['A', 'B', 'C'], 2).codes).toEqual(['A', 'B']);
  });

  it('escribe en una posición lejana sin perder las anteriores', () => {
    expect(setCodeAt(['A'], 3, 'D')).toEqual(['A', '', '', 'D']);
    expect(setCodeAt(['A', 'B'], 0, 'X')).toEqual(['X', 'B']);
  });
});
