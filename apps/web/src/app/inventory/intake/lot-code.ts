/** Lo mínimo de un lote para sugerir el siguiente código. */
export interface LotCodeSource {
  lotCode: string;
  createdAt: string;
}

/**
 * Siguiente código de lote a partir de los que ya tiene el producto en la
 * sede: toma el formato del lote más reciente que termina en número (p. ej.
 * «L-2024-007» o «CAFE15») y suma 1 al mayor de ese formato, conservando los
 * ceros a la izquierda. Sin lotes numerados, usa el formato automático de la
 * API: LOT-AAAAMMDD-001. Nunca devuelve un código que ya exista.
 */
export function suggestLotCode(
  lots: readonly LotCodeSource[],
  today: string,
): string {
  const taken = new Set(lots.map((l) => l.lotCode.toLowerCase()));
  const numbered = lots
    .map((lot) => ({ lot, match: /^(.*?)(\d+)$/.exec(lot.lotCode.trim()) }))
    .filter(
      (x): x is { lot: LotCodeSource; match: RegExpExecArray } => !!x.match,
    )
    .sort((a, b) => b.lot.createdAt.localeCompare(a.lot.createdAt));

  let prefix: string;
  let next: number;
  let width: number;
  if (numbered.length) {
    // El formato lo define el lote más reciente; el número, el mayor de ese formato.
    prefix = numbered[0].match[1];
    const same = numbered.filter((x) => x.match[1] === prefix);
    next = Math.max(...same.map((x) => Number(x.match[2]))) + 1;
    width = Math.max(...same.map((x) => x.match[2].length));
  } else {
    prefix = `LOT-${today.replaceAll('-', '')}-`;
    next = 1;
    width = 3;
  }
  for (; ; next++) {
    const code = `${prefix}${String(next).padStart(width, '0')}`;
    if (!taken.has(code.toLowerCase())) return code;
  }
}
