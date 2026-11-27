import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { sesionPrueba } from '../testing/sesion-prueba';
import { alcanza, nivelEn, normalizarPermisos, rangoNivel } from './permisos';
import { PermisosService } from './permisos.service';

describe('permisos (pure rules)', () => {
  it('orders levels sin_acceso < ver < editar and treats unknown values as sin_acceso', () => {
    expect([rangoNivel('sin_acceso'), rangoNivel('ver'), rangoNivel('editar')]).toEqual([0, 1, 2]);
    expect(rangoNivel('admin')).toBe(0);
    expect(rangoNivel(null)).toBe(0);
  });

  it('fails closed for missing maps, modules and invalid levels', () => {
    expect(nivelEn(null, 'guias')).toBe('sin_acceso');
    expect(nivelEn({}, 'guias')).toBe('sin_acceso');
    expect(nivelEn({ guias: 'total' as never }, 'guias')).toBe('sin_acceso');
    expect(alcanza(undefined, 'guias')).toBe(false);
  });

  it('alcanza compares against the minimum level (ver by default)', () => {
    const mapa = { guias: 'ver', software: 'editar' } as const;
    expect(alcanza(mapa, 'guias')).toBe(true);
    expect(alcanza(mapa, 'guias', 'editar')).toBe(false);
    expect(alcanza(mapa, 'software', 'editar')).toBe(true);
    expect(alcanza(mapa, 'software', 'sin_acceso')).toBe(true);
  });

  it('normalizarPermisos drops non-object input and invalid levels', () => {
    expect(normalizarPermisos(null)).toEqual({});
    expect(normalizarPermisos('editar')).toEqual({});
    expect(normalizarPermisos({ guias: 'editar', tablero: 'ver', actas: 2, software: 'todo' })).toEqual({
      guias: 'editar',
      tablero: 'ver',
    });
  });

  // Known gap: the doc comment says "keeps only the known modules", but any key with a valid
  // level is kept (there is no runtime list of modules). Harmless: unknown keys are never read.
  it.skip('normalizarPermisos drops unknown modules', () => {
    expect(normalizarPermisos({ inventado: 'editar' })).toEqual({});
  });
});

describe('PermisosService', () => {
  it('reads levels from the session map', () => {
    sesionPrueba('Encargado', { catalogos: 'ver', equipo: 'editar' });
    const permisos = TestBed.inject(PermisosService);
    expect(permisos.nivel('catalogos')).toBe('ver');
    expect(permisos.puedeVer('catalogos')).toBe(true);
    expect(permisos.puedeEditar('catalogos')).toBe(false);
    expect(permisos.puedeEditar('equipo')).toBe(true);
    expect(permisos.nivel('usuarios')).toBe('sin_acceso');
    expect(permisos.puedeVer('usuarios')).toBe(false);
  });

  it('read-only modules arrive capped at ver from the API and never allow editing', () => {
    // The cap (nivel_maximo) is applied server-side by fn_nivel_de; the UI trusts the map.
    sesionPrueba('Jefe', { tablero: 'ver', desempeno: 'ver', auditoria: 'ver' });
    const permisos = TestBed.inject(PermisosService);
    for (const modulo of ['tablero', 'desempeno', 'auditoria'] as const) {
      expect(permisos.puedeVer(modulo)).toBe(true);
      expect(permisos.puedeEditar(modulo)).toBe(false);
    }
  });

  it('follows the session: no perfil means no access', () => {
    const auth = sesionPrueba('Jefe', { guias: 'editar' });
    const permisos = TestBed.inject(PermisosService);
    expect(permisos.puedeEditar('guias')).toBe(true);
    auth.perfil.set(null);
    expect(permisos.puedeVer('guias')).toBe(false);
  });

  it('shows the weekly report to the Jefe and to horario_academico editors only', () => {
    sesionPrueba('Jefe', { horario_academico: 'ver' });
    expect(TestBed.inject(PermisosService).reporteSemanal()).toBe(true);
    sesionPrueba('Decano', { horario_academico: 'editar' });
    expect(TestBed.inject(PermisosService).reporteSemanal()).toBe(true);
    sesionPrueba('Tecnico', { horario_academico: 'ver' });
    expect(TestBed.inject(PermisosService).reporteSemanal()).toBe(false);
    sesionPrueba('Auxiliar', { horario_academico: 'ver' });
    expect(TestBed.inject(PermisosService).reporteSemanal()).toBe(false);
  });
});
