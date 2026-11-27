import { describe, expect, it } from 'vitest';
import { Periodo } from '../../core/horarios-tecnicos.service';
import { etiquetaPeriodo, periodoInicial, periodoVecino } from './horarios-periodo';

const p = (id: number, inicio: string, fin: string, vigente = false): Periodo => ({
  id, nombre: `Módulo ${id}`, fecha_inicio: inicio, fecha_fin: fin, vigente,
});

const PERIODOS = [
  p(9, '2026-09-03', '2026-09-30'),
  p(10, '2026-10-01', '2026-10-28'),
  p(11, '2026-10-29', '2026-11-26', true),
  p(12, '2026-11-27', '2026-12-23'),
];

describe('periodoInicial', () => {
  it('starts on the module named in the URL', () => {
    expect(periodoInicial(PERIODOS, 10)?.id).toBe(10);
  });

  it('falls back to the module in force when the URL has none or an unknown one', () => {
    expect(periodoInicial(PERIODOS, null)?.id).toBe(11);
    expect(periodoInicial(PERIODOS, 999)?.id).toBe(11);
  });

  it('takes the latest module when none is in force', () => {
    const sinVigente = PERIODOS.map((x) => ({ ...x, vigente: false }));
    expect(periodoInicial(sinVigente, null)?.id).toBe(12);
  });

  it('is null without modules', () => {
    expect(periodoInicial([], 10)).toBeNull();
  });
});

describe('periodoVecino', () => {
  it('moves to the previous and the next module in the list', () => {
    expect(periodoVecino(PERIODOS, 11, -1)?.id).toBe(10);
    expect(periodoVecino(PERIODOS, 11, 1)?.id).toBe(12);
  });

  it('is null past either end or for an unknown module', () => {
    expect(periodoVecino(PERIODOS, 9, -1)).toBeNull();
    expect(periodoVecino(PERIODOS, 12, 1)).toBeNull();
    expect(periodoVecino(PERIODOS, 999, 1)).toBeNull();
  });
});

describe('etiquetaPeriodo', () => {
  it('shows the name and the dd/MM range', () => {
    expect(etiquetaPeriodo(PERIODOS[2])).toBe('Módulo 11 · 29/10 – 26/11');
    expect(etiquetaPeriodo(p(1, '2027-01-04', '2027-02-01'))).toBe('Módulo 1 · 04/01 – 01/02');
  });
});
