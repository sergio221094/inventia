import { suggestLotCode } from './lot-code';

const lot = (lotCode: string, createdAt = '2026-12-01T10:00:00Z') => ({
  lotCode,
  createdAt,
});

describe('sugerencia de código de lote', () => {
  it('sin lotes usa el formato automático de la API', () => {
    expect(suggestLotCode([], '2026-12-10')).toBe('LOT-20261210-001');
  });

  it('suma 1 al mayor y conserva los ceros a la izquierda', () => {
    expect(
      suggestLotCode(
        [lot('L-2024-007'), lot('L-2024-003'), lot('L-2024-010')],
        '2026-12-10',
      ),
    ).toBe('L-2024-011');
    expect(suggestLotCode([lot('CAFE9')], '2026-12-10')).toBe('CAFE10');
  });

  it('toma el formato del lote más reciente', () => {
    expect(
      suggestLotCode(
        [
          lot('A-050', '2026-11-01T00:00:00Z'),
          lot('B-002', '2026-12-05T00:00:00Z'),
          lot('B-001', '2026-12-04T00:00:00Z'),
        ],
        '2026-12-10',
      ),
    ).toBe('B-003');
  });

  it('ignora los códigos sin número y no repite uno existente', () => {
    expect(suggestLotCode([lot('ESPECIAL')], '2026-12-10')).toBe(
      'LOT-20261210-001',
    );
    expect(
      suggestLotCode([lot('ESPECIAL'), lot('LOT-20261210-001')], '2026-12-10'),
    ).toBe('LOT-20261210-002');
  });
});
