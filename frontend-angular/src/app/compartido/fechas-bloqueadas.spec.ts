import { describe, expect, it } from 'vitest';
import { sumarDias, sumarMeses } from '../core/fechas';
import { diaPermitido, motivoFechaBloqueada, textoFechaBloqueada } from './campo-fecha.component';

// 2026-10-11 is a Sunday; 2026-11-02 (Monday) is Todos Santos.
const FERIADOS = new Map([
  ['2026-11-02', 'Todos Santos'],
  ['2026-10-10', 'Prueba sábado'],
]);

describe('blocked dates (Sundays and feriados)', () => {
  it('explains why a date is blocked', () => {
    expect(motivoFechaBloqueada('2026-10-11', FERIADOS)).toBe('Domingo');
    expect(motivoFechaBloqueada('2026-11-02', FERIADOS)).toBe('Feriado: Todos Santos');
    expect(motivoFechaBloqueada('2026-11-02', new Set(['2026-11-02']))).toBe('Feriado');
    expect(motivoFechaBloqueada('2026-10-12', FERIADOS)).toBe('');
    expect(motivoFechaBloqueada('2026-10-17', FERIADOS)).toBe(''); // Saturdays are allowed
    expect(motivoFechaBloqueada('2026-10-11', FERIADOS, false)).toBe('');
  });

  it('builds the inline error sentence', () => {
    expect(textoFechaBloqueada('2026-10-11', FERIADOS)).toBe('El 11/10/2026 es domingo');
    expect(textoFechaBloqueada('2026-11-02', FERIADOS)).toBe('El 02/11/2026 es feriado: Todos Santos');
    expect(textoFechaBloqueada('2026-10-12', FERIADOS)).toBe('');
    expect(textoFechaBloqueada('', FERIADOS)).toBe('');
  });

  it('Nueva atención defaults to the closest previous allowed day', () => {
    expect(diaPermitido('2026-10-12', -1, FERIADOS)).toBe('2026-10-12');
    // Sunday 11 -> Saturday 10 is a feriado here -> Friday 9
    expect(diaPermitido('2026-10-11', -1, FERIADOS)).toBe('2026-10-09');
    // Monday 2 Nov (feriado) -> Sunday 1 -> Saturday 31 Oct
    expect(diaPermitido('2026-11-02', -1, FERIADOS)).toBe('2026-10-31');
  });

  it('asignación start defaults to the next allowed day', () => {
    expect(diaPermitido('2026-10-11', 1, FERIADOS)).toBe('2026-10-12');
    // Sunday 1 Nov -> Monday 2 (feriado) -> Tuesday 3
    expect(diaPermitido('2026-11-01', 1, FERIADOS)).toBe('2026-11-03');
  });

  it('asignación end (start + months - 1 day) moves back to the previous allowed day', () => {
    // Same expression as AsignacionFormComponent: start 2026-03-06 + 4 months - 1 day = Sunday 2026-07-05
    const fin = (inicio: string, meses: number) => diaPermitido(sumarDias(sumarMeses(inicio, meses), -1), -1, FERIADOS);
    expect(fin('2026-03-06', 4)).toBe('2026-07-04');
    expect(fin('2026-03-02', 4)).toBe('2026-07-01');
  });
});
