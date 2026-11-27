import { chipsRango, fechaCorta, normalizarRango, rangoActivo, rangoPreset, textoRango } from './rango-fechas';

const HOY = '2026-10-13';

describe('rango de fechas', () => {
  it('shortens dates of the current year and keeps the year otherwise', () => {
    expect(fechaCorta('2026-10-01', HOY)).toBe('01/10');
    expect(fechaCorta('2025-12-31', HOY)).toBe('31/12/25');
  });

  it('labels every kind of range', () => {
    expect(textoRango({ desde: null, hasta: null }, HOY)).toBe('Todas');
    expect(textoRango({ desde: '2026-10-01', hasta: '2026-10-13' }, HOY)).toBe('01/10 – 13/10');
    expect(textoRango({ desde: '2026-10-13', hasta: '2026-10-13' }, HOY)).toBe('13/10');
    expect(textoRango({ desde: '2026-10-01', hasta: null }, HOY)).toBe('Desde 01/10');
    expect(textoRango({ desde: null, hasta: '2026-10-13' }, HOY)).toBe('Hasta 13/10');
  });

  it('knows when a range filters', () => {
    expect(rangoActivo({ desde: null, hasta: null })).toBe(false);
    expect(rangoActivo({ desde: null, hasta: '2026-10-13' })).toBe(true);
  });

  it('builds the presets ending today', () => {
    expect(rangoPreset('hoy', HOY)).toEqual({ desde: HOY, hasta: HOY });
    expect(rangoPreset('semana', HOY)).toEqual({ desde: '2026-10-07', hasta: HOY });
    expect(rangoPreset('mes', HOY)).toEqual({ desde: '2026-10-01', hasta: HOY });
    expect(rangoPreset('semana', '2026-03-03')).toEqual({ desde: '2026-02-25', hasta: '2026-03-03' });
  });

  it('gives one chip only for an active range', () => {
    expect(chipsRango({ desde: null, hasta: null }, HOY)).toEqual([]);
    expect(chipsRango({ desde: '2026-10-01', hasta: '2026-10-13' }, HOY)).toEqual([{ clave: 'fecha', texto: 'Fecha: 01/10 – 13/10' }]);
  });

  it('swaps a reversed range', () => {
    expect(normalizarRango({ desde: '2026-10-13', hasta: '2026-10-01' })).toEqual({ desde: '2026-10-01', hasta: '2026-10-13' });
  });
});
