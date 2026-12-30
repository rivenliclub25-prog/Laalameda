import { describe, expect, it } from 'vitest';
import { jornadaDe } from './jornadaLocal';

describe('jornadaDe (igual que _jornada_fecha)', () => {
  it('de día es la fecha de Madrid', () => {
    expect(jornadaDe(new Date('2026-12-30T22:00:00Z'), '03:00:00')).toBe('2026-12-30'); // 23:00 en Madrid
  });
  it('de madrugada, antes del cierre, sigue siendo la jornada anterior', () => {
    expect(jornadaDe(new Date('2026-12-31T01:30:00Z'), '03:00:00')).toBe('2026-12-30'); // 02:30 en Madrid
  });
  it('después del cierre ya es la jornada nueva', () => {
    expect(jornadaDe(new Date('2026-12-31T02:30:00Z'), '03:00')).toBe('2026-12-31'); // 03:30 en Madrid
  });
  it('en verano (UTC+2)', () => {
    expect(jornadaDe(new Date('2026-07-15T23:30:00Z'), '03:00:00')).toBe('2026-07-15'); // 01:30 en Madrid
  });
  it('un cierre por la tarde no resta nada', () => {
    expect(jornadaDe(new Date('2026-12-31T01:30:00Z'), '23:00:00')).toBe('2026-12-31');
  });
});
