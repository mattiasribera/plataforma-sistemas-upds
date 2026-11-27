import { describe, expect, it } from 'vitest';
import type { Software } from './modelos';
import {
  descripcionProgramas, detallesConProgramas, filtrarCatalogo, idsEnTexto, MAX_PROGRAMAS, nombresProgramas, validarProgramas,
} from './software-ticket';

const sw = (id: number, nombre: string, cambios: Partial<Software> = {}): Software => ({
  id, nombre, licencia: 'gratuita', uso: '', esencial: false, docentes: false, activo: true, tipo: 'programa',
  categoria: null, version: null, notas: null, ambientes: [], ...cambios,
});

const CATALOGO = [sw(1, 'SPSS'), sw(2, 'Docker Desktop'), sw(3, 'Ubuntu 24.04', { tipo: 'iso' }), sw(4, 'Visual Basic 6', { activo: false }),
  sw(5, 'Python')];

describe('catalogue picker', () => {
  it('searches active programs by name ignoring accents and case, sorted by name', () => {
    expect(filtrarCatalogo(CATALOGO, '').map((s) => s.id)).toEqual([2, 5, 1, 3]);
    expect(filtrarCatalogo(CATALOGO, 'ubúntu').map((s) => s.id)).toEqual([3]);
    expect(filtrarCatalogo(CATALOGO, 'visual').map((s) => s.id)).toEqual([]);
  });

  it('keeps an inactive program that is already selected (old ticket)', () => {
    expect(filtrarCatalogo(CATALOGO, 'visual', [4]).map((s) => s.id)).toEqual([4]);
  });

  it('names the selected programs in their order, unknown ids as #id', () => {
    expect(nombresProgramas([3, 1, 99], CATALOGO)).toEqual(['Ubuntu 24.04', 'SPSS', '#99']);
  });

  it('finds catalogue programs named in a template text', () => {
    expect(idsEnTexto('Instalar SPSS y python para Estadística', CATALOGO)).toEqual([1, 5]);
  });
});

describe('ticket payload', () => {
  it('describes a programas ticket with the action and the names', () => {
    expect(descripcionProgramas('Instalar', [1, 2], CATALOGO)).toBe('Instalar: SPSS, Docker Desktop');
    // Old tickets keep their free text when nothing was picked
    expect(descripcionProgramas('Actualizar', [], CATALOGO, 'SPSS 29')).toBe('Actualizar: SPSS 29');
  });

  it('validates the selection in Spanish', () => {
    expect(validarProgramas([], true)).toBe('Elige al menos un programa del catálogo.');
    expect(validarProgramas([], false)).toBeNull();
    expect(validarProgramas(Array.from({ length: MAX_PROGRAMAS + 1 }, (_, i) => i + 1), true)).toBe('Puedes elegir hasta 20 programas.');
    expect(validarProgramas([1, 2], true)).toBeNull();
  });

  it('keeps software_ids only on programas and docente install requests, accion only on programas', () => {
    expect(detallesConProgramas('programas', { accion: 'instalar', software_ids: [1] })).toEqual({ accion: 'instalar', software_ids: [1] });
    expect(detallesConProgramas('programas', { accion: 'instalar', software_ids: [] })).toEqual({ accion: 'instalar' });
    expect(detallesConProgramas('docente', { pedido: 'instalar_programa', software_ids: [1], accion: 'instalar' }))
      .toEqual({ pedido: 'instalar_programa', software_ids: [1] });
    expect(detallesConProgramas('docente', { pedido: 'equipo', software_ids: [1] })).toEqual({ pedido: 'equipo' });
    expect(detallesConProgramas('preventivo', { checklist: ['antivirus'], software_ids: [1] })).toEqual({ checklist: ['antivirus'] });
  });
});
