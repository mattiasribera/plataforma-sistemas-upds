import { tituloDia } from './atenciones-soporte-tabla.component';

describe('tituloDia (day headings of the Soporte list)', () => {
  const hoy = '2026-11-10';

  it('names today and yesterday', () => {
    expect(tituloDia('2026-11-10', hoy)).toBe('Hoy');
    expect(tituloDia('2026-11-09', hoy)).toBe('Ayer');
  });

  it('gives the weekday and dd/mm for older days of this year', () => {
    expect(tituloDia('2026-10-15', hoy)).toBe('Jueves 15/10');
  });

  it('adds the year for other years', () => {
    expect(tituloDia('2025-12-31', hoy)).toBe('Miércoles 31/12/2025');
  });
});
