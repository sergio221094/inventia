/** Máximo de unidades que se etiquetan una por una en un mismo ingreso. */
export const MAX_UNIT_FIELDS = 200;

/** Cantidad de campos de código que corresponde a una cantidad de ingreso. */
export function unitFieldCount(quantity: number | null | undefined): number {
  if (!quantity || !Number.isInteger(quantity) || quantity < 1) return 0;
  return quantity;
}

/** Posiciones de los campos: 0 … cantidad-1 (para dibujarlos). */
export function unitSlots(quantity: number | null | undefined): number[] {
  const n = Math.min(unitFieldCount(quantity), MAX_UNIT_FIELDS);
  return Array.from({ length: n }, (_, i) => i);
}

export interface UnitCodeCheck {
  /** Códigos ya limpios (uno por unidad). */
  codes: string[];
  /** Campos todavía vacíos. */
  missing: number;
  /** Códigos que aparecen más de una vez. */
  duplicates: string[];
}

/**
 * Revisa lo escrito en los `quantity` campos de código: cuántos faltan y
 * cuáles se repiten. Lo que sobra (si la cantidad bajó) se ignora.
 */
export function checkUnitCodes(
  values: string[],
  quantity: number | null | undefined,
): UnitCodeCheck {
  const n = unitFieldCount(quantity);
  const codes = Array.from({ length: n }, (_, i) => (values[i] ?? '').trim());
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const code of codes) {
    if (!code) continue;
    if (seen.has(code)) dup.add(code);
    seen.add(code);
  }
  return {
    codes,
    missing: codes.filter((c) => !c).length,
    duplicates: [...dup],
  };
}

/** Pone `value` en la posición `index`, rellenando con vacíos si hace falta. */
export function setCodeAt(
  values: string[],
  index: number,
  value: string,
): string[] {
  const next = [...values];
  while (next.length <= index) next.push('');
  next[index] = value;
  return next;
}
