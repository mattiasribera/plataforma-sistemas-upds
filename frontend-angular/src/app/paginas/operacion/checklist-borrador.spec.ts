import { describe, expect, it } from 'vitest';
import {
  claveCola, combinar, completo, conCambio, estadoItem, problemas, quitarDeCola, respuestasDe,
} from './checklist-borrador';

describe('autosaved checklist draft (pure rules)', () => {
  it('reads the server draft as item → answer; no draft is empty', () => {
    expect(respuestasDe(null)).toEqual({});
    expect(respuestasDe({
      respuestas: [
        { item_id: 1, ok: true, nota: null },
        { item_id: 2, ok: false, nota: 'Foco quemado' },
        { item_id: null, ok: true, nota: null },
      ],
    })).toEqual({ 1: { ok: true, nota: null }, 2: { ok: false, nota: 'Foco quemado' } });
  });

  it('lets queued local changes win over the server, and a queued removal drop the answer', () => {
    const servidor = { 1: { ok: true, nota: null }, 2: { ok: false, nota: 'x' } };
    expect(combinar(servidor, { 2: { ok: true, nota: null }, 3: { ok: false, nota: null } })).toEqual({
      1: { ok: true, nota: null }, 2: { ok: true, nota: null }, 3: { ok: false, nota: null },
    });
    expect(combinar(servidor, { 1: null })).toEqual({ 2: { ok: false, nota: 'x' } });
  });

  it('queues the last change per item and clears it only when that same change was saved', () => {
    const cola = conCambio({}, 4, { ok: false, nota: null });
    const nueva = conCambio(cola, 4, { ok: true, nota: null });
    expect(nueva).toEqual({ 4: { ok: true, nota: null } });
    // An older send finishing must not clear a newer queued change
    expect(quitarDeCola(nueva, 4, { ok: false, nota: null })).toEqual(nueva);
    expect(quitarDeCola(nueva, 4, { ok: true, nota: null })).toEqual({});
    expect(quitarDeCola(conCambio({}, 5, null), 5, null)).toEqual({});
  });

  it('shows per item whether its answer is saved, pending or not answered', () => {
    const cola = { 2: { ok: true, nota: null } };
    expect(estadoItem(1, { 1: { ok: true, nota: null } }, cola)).toBe('guardado');
    expect(estadoItem(2, { 2: { ok: true, nota: null } }, cola)).toBe('pendiente');
    expect(estadoItem(3, {}, cola)).toBe('sin-responder');
  });

  it('is complete when every item has an answer, and counts problems', () => {
    const r = { 1: { ok: true, nota: null }, 2: { ok: false, nota: null } };
    expect(completo([1, 2], r)).toBe(true);
    expect(completo([1, 2, 3], r)).toBe(false);
    expect(completo([], r)).toBe(false);
    expect(problemas([1, 2], r)).toBe(1);
    expect(problemas([1], r)).toBe(0);
  });

  it('keys the local queue by day, turno, lab and tipo', () => {
    expect(claveCola('2026-10-14', 'M', 7, 'apertura')).toBe('upds.checklist.cola.2026-10-14.M.7.apertura');
  });
});
