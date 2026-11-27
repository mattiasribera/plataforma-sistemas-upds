import { describe, expect, it } from 'vitest';
import type { ArbolJerarquia, AtencionSoporte } from '../../core/soporte.service';
import { accionesTablaSoporte } from './pendientes-soporte';
import { areasReclasificables, reclasificada } from './reclasificar-soporte';

const arbol: ArbolJerarquia = {
  padres: [{ id: 1, nombre: 'Académico', orden: 1 }],
  grupos: [{ id: 10, grupo_padre_id: 1, nombre: 'Ingeniería' }],
  areas: [
    { id: 100, grupo_padre_id: 1, grupo_id: 10, nombre: 'Laboratorio A' },
    { id: 101, grupo_padre_id: 1, grupo_id: null, nombre: 'Rectorado' },
  ],
};

const atencion = {
  id: 5, area_solicitante: 'Vieja', area_id: 7, area_nombre: 'Vieja', grupo_id: 3, grupo_nombre: 'G', grupo_padre_id: 2, grupo_padre_nombre: 'P', estado: 'resuelta',
} as AtencionSoporte;

describe('reclassifying the área of a Soporte attention', () => {
  it('offers only áreas (the API needs an area_id), never a bare dependencia', () => {
    expect(areasReclasificables(arbol).map((d) => d.clave)).toEqual(['a100', 'a101']);
    expect(areasReclasificables(null)).toEqual([]);
  });

  it('updates the row like the API derives it: área, dependencia, sector and legacy name', () => {
    expect(reclasificada(atencion, arbol, 100)).toMatchObject({
      id: 5, area_id: 100, area_nombre: 'Laboratorio A', area_solicitante: 'Laboratorio A',
      grupo_id: 10, grupo_nombre: 'Ingeniería', grupo_padre_id: 1, grupo_padre_nombre: 'Académico',
    });
    expect(reclasificada(atencion, arbol, 101)).toMatchObject({ area_id: 101, grupo_id: null, grupo_nombre: null, grupo_padre_id: 1 });
    // Unknown área: the row stays as it was
    expect(reclasificada(atencion, arbol, 999)).toBe(atencion);
  });

  it('adds "Reclasificar área" to the row actions only for soporte_gestion editar', () => {
    expect(accionesTablaSoporte({ estado: 'resuelta' }, true).map((a) => a.clave)).toEqual(['ver', 'reclasificar']);
    expect(accionesTablaSoporte({ estado: 'pendiente' }, true).map((a) => a.clave)).toEqual(['ver', 'resolver', 'reclasificar']);
    expect(accionesTablaSoporte({ estado: 'resuelta' }, false).map((a) => a.clave)).toEqual(['ver']);
    expect(accionesTablaSoporte({ estado: 'pendiente' }, true)).toBe(accionesTablaSoporte({ estado: 'pendiente' }, true));
  });
});
