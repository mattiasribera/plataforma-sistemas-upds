import { agruparPorTramo, diasRestantes, TRAMOS, textoDias, tramoDe } from './urgencia';

describe('urgencia de vencimientos', () => {
  it('counts calendar days between ISO dates (negative when expired)', () => {
    expect(diasRestantes('2026-10-12', '2026-10-12')).toBe(0);
    expect(diasRestantes('2026-10-19', '2026-10-12')).toBe(7);
    expect(diasRestantes('2026-10-10', '2026-10-12')).toBe(-2);
    // Across months, years and a DST-free calendar
    expect(diasRestantes('2026-11-01', '2026-10-31')).toBe(1);
    expect(diasRestantes('2027-01-01', '2026-12-31')).toBe(1);
    expect(diasRestantes('2028-03-01', '2028-02-28')).toBe(2);
  });

  it('puts each day count in its bucket (same limits as the API)', () => {
    expect(tramoDe(-1)).toBe('vencido');
    expect(tramoDe(0)).toBe('en_7');
    expect(tramoDe(7)).toBe('en_7');
    expect(tramoDe(8)).toBe('en_15');
    expect(tramoDe(15)).toBe('en_15');
    expect(tramoDe(16)).toBe('en_30');
    expect(tramoDe(30)).toBe('en_30');
    expect(tramoDe(31)).toBe('mas_adelante');
  });

  it('reads the days left in plain Spanish', () => {
    expect(textoDias(0)).toBe('Vence hoy');
    expect(textoDias(1)).toBe('Vence mañana');
    expect(textoDias(12)).toBe('Faltan 12 días');
    expect(textoDias(-1)).toBe('Venció ayer');
    expect(textoDias(-5)).toBe('Venció hace 5 días');
  });

  it('groups items in urgency order, keeps empty buckets out and sorts by date', () => {
    const hoy = '2026-10-12';
    const items = [
      { id: 1, fecha_vencimiento: '2026-12-31' },
      { id: 2, fecha_vencimiento: '2026-10-15' },
      { id: 3, fecha_vencimiento: '2026-10-01' },
      { id: 4, fecha_vencimiento: '2026-10-13' },
      { id: 5, fecha_vencimiento: '2026-11-05' },
    ];
    const grupos = agruparPorTramo(items, hoy);
    expect(grupos.map((g) => g.tramo)).toEqual(['vencido', 'en_7', 'en_30', 'mas_adelante']);
    expect(grupos[1].items.map((i) => i.id)).toEqual([4, 2]);
    expect(grupos[0].etiqueta).toBe('Vencido');
    expect(agruparPorTramo([], hoy)).toEqual([]);
  });

  it('labels every bucket with a status tone', () => {
    expect(TRAMOS.map((t) => t.tramo)).toEqual(['vencido', 'en_7', 'en_15', 'en_30', 'mas_adelante']);
    expect(TRAMOS.find((t) => t.tramo === 'vencido')?.estilo.tono).toBe('error');
  });
});
