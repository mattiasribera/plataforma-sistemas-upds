import { describe, expect, it } from 'vitest';
import type { Atencion } from '../../core/modelos';
import { devoluciones, escaladaPendiente, MOTIVO_BLOQUEO_ESCALADA, puedeEscalar, textoDevolucion } from './escalado-soporte';

type Ticket = Pick<Atencion, 'estado' | 'tipo' | 'soporte_id' | 'soporte_estado'>;
const t = (extra: Partial<Ticket> = {}): Ticket => ({ estado: 'pendiente', tipo: 'docente', soporte_id: null, soporte_estado: null, ...extra });

describe('lab tickets escalated to Soporte', () => {
  it('is blocked only while the Soporte ticket is pending', () => {
    expect(escaladaPendiente(t())).toBe(false);
    expect(escaladaPendiente(t({ soporte_id: 9, soporte_estado: 'pendiente' }))).toBe(true);
    expect(escaladaPendiente(t({ soporte_id: 9, soporte_estado: 'resuelta' }))).toBe(false);
    expect(MOTIVO_BLOQUEO_ESCALADA).toContain('Pendientes de Soporte');
  });

  it('can be escalated once, while open, one ticket at a time, by someone who attends', () => {
    expect(puedeEscalar([t()], true)).toBe(true);
    expect(puedeEscalar([t({ estado: 'en_proceso' })], true)).toBe(true);
    expect(puedeEscalar([t()], false)).toBe(false);
    expect(puedeEscalar([t({ estado: 'resuelto' })], true)).toBe(false);
    expect(puedeEscalar([t({ soporte_id: 4, soporte_estado: 'resuelta' })], true)).toBe(false);
    expect(puedeEscalar([t({ tipo: 'cambio_estado' })], true)).toBe(false);
    expect(puedeEscalar([t(), t()], true)).toBe(false);
    expect(puedeEscalar([], true)).toBe(false);
  });
});

describe('lab tickets sent back by Soporte', () => {
  const d = (motivo: string, en = '2026-10-14T15:00:00+00:00') => ({ motivo, por: 'Ana Técnica', por_id: 3, en });

  it('reads the history from detalles, ignoring anything malformed', () => {
    expect(devoluciones({})).toEqual([]);
    expect(devoluciones(null)).toEqual([]);
    expect(devoluciones({ devoluciones: 'no' })).toEqual([]);
    expect(devoluciones({ devoluciones: [d('uno'), { motivo: 5 }, null, d('dos')] }).map((x) => x.motivo)).toEqual(['uno', 'dos']);
  });

  it('labels the chip with how many times it came back', () => {
    expect(textoDevolucion([])).toBe('');
    expect(textoDevolucion([d('uno')])).toBe('Devuelto por Soporte');
    expect(textoDevolucion([d('uno'), d('dos')])).toBe('Devuelto por Soporte · 2 veces');
  });

  it('can be escalated again after Soporte sent it back (the link is gone)', () => {
    expect(puedeEscalar([t({ soporte_id: null, soporte_estado: null })], true)).toBe(true);
  });
});
