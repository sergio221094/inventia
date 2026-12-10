/** Unidades de medida que se ofrecen siempre, con su nombre para la lista. */
export const COMMON_UNITS: readonly { value: string; label: string }[] = [
  { value: 'unidad', label: 'Unidad' },
  { value: 'kg', label: 'Kilogramo (kg)' },
  { value: 'g', label: 'Gramo (g)' },
  { value: 'lb', label: 'Libra (lb)' },
  { value: 'L', label: 'Litro (L)' },
  { value: 'ml', label: 'Mililitro (ml)' },
  { value: 'galón', label: 'Galón' },
  { value: 'm', label: 'Metro (m)' },
  { value: 'cm', label: 'Centímetro (cm)' },
  { value: 'caja', label: 'Caja' },
  { value: 'paquete', label: 'Paquete' },
  { value: 'bolsa', label: 'Bolsa' },
  { value: 'botella', label: 'Botella' },
  { value: 'docena', label: 'Docena' },
  { value: 'par', label: 'Par' },
  { value: 'rollo', label: 'Rollo' },
  { value: 'bulto', label: 'Bulto' },
];

/** Valor de la última opción del selector: escribir una unidad nueva. */
export const NEW_UNIT = '__nueva__';

/**
 * Opciones del selector: las comunes, luego las que ya usa el comercio (y la
 * actual del producto, si no está entre ellas). Sin repetir, sin distinguir
 * mayúsculas. «unit» es el valor por defecto antiguo de la base: no se sugiere.
 */
export function unitOptions(
  tenantUnits: readonly string[],
  current?: string,
): { value: string; label: string }[] {
  const options = [...COMMON_UNITS];
  const seen = new Set(options.map((o) => o.value.toLowerCase()));
  const extra = tenantUnits.filter((u) => u !== 'unit');
  if (current) extra.push(current);
  for (const unit of extra) {
    const value = unit.trim();
    if (!value || seen.has(value.toLowerCase())) continue;
    seen.add(value.toLowerCase());
    options.push({ value, label: value });
  }
  return options;
}
