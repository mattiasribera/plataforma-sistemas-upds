import { cifraEn, curvaSalida, debeAnimarCifra, decimalesDe, leerCifra, textoCifra } from './cifra';

describe('animated figures', () => {
  it('reads numbers and numeric strings only', () => {
    expect(leerCifra(12)).toBe(12);
    expect(leerCifra('12.5')).toBe(12.5);
    expect(leerCifra('-3')).toBe(-3);
    expect(leerCifra('—')).toBeNull();
    expect(leerCifra('Redes/Conectividad')).toBeNull();
    expect(leerCifra(null)).toBeNull();
    expect(leerCifra(Number.NaN)).toBeNull();
  });

  it('keeps the decimals of the target (at most 2)', () => {
    expect(decimalesDe(12)).toBe(0);
    expect(decimalesDe('12.5')).toBe(1);
    expect(decimalesDe(1.23456)).toBe(2);
  });

  it('eases out: fast at first, settling on the target', () => {
    expect(curvaSalida(0)).toBe(0);
    expect(curvaSalida(1)).toBe(1);
    expect(curvaSalida(0.5)).toBeGreaterThan(0.5);
    expect(curvaSalida(2)).toBe(1);
    expect(curvaSalida(-1)).toBe(0);
  });

  it('interpolates between the previous and the new value', () => {
    expect(cifraEn(10, 20, 0, 0)).toBe(10);
    expect(cifraEn(10, 20, 1, 0)).toBe(20);
    const medio = cifraEn(10, 20, 0.5, 0);
    expect(medio).toBeGreaterThan(15);
    expect(medio).toBeLessThan(20);
    expect(Number.isInteger(medio)).toBe(true);
    expect(cifraEn(20, 10, 0.5, 0)).toBeLessThan(15);
    expect(cifraEn(1, 2, 0.5, 1)).toBeCloseTo(1.9, 5);
  });

  it('formats with the target decimals', () => {
    expect(textoCifra(7, 0)).toBe('7');
    expect(textoCifra(1.9, 1)).toBe('1.9');
  });

  it('animates only a real change of a number, never under reduced motion', () => {
    expect(debeAnimarCifra(null, 5, false)).toBe(false);
    expect(debeAnimarCifra(5, 5, false)).toBe(false);
    expect(debeAnimarCifra(5, null, false)).toBe(false);
    expect(debeAnimarCifra(4, 5, true)).toBe(false);
    expect(debeAnimarCifra(4, 5, false)).toBe(true);
  });
});
