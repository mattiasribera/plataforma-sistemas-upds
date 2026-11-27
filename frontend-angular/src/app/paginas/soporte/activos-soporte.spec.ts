import { describe, expect, it } from 'vitest';
import type { OpcionActivo } from '../../core/inventario.service';
import type { InsumoUsado } from '../../core/soporte.service';
import { cambioActivo, detalleInsumos, opcionesActivoSoporte, resumenInsumos, textoActivo } from './activos-soporte';

const OPCION = (id: number, area_id: number, extra: Partial<OpcionActivo> = {}): OpcionActivo => ({
  id, codigo_activo: `ACT-${id}`, tipo: 'impresora', marca: 'HP', modelo: 'M404', numero_serie: `S${id}`, estado: 'operativo',
  area_id, area_nombre: `Área ${area_id}`, ...extra,
});
const OPCIONES = [OPCION(1, 10), OPCION(2, 20), OPCION(3, 10, { marca: null, modelo: null, numero_serie: null })];

describe('opcionesActivoSoporte', () => {
  it('keeps only the assets of the chosen área by default', () => {
    expect(opcionesActivoSoporte(OPCIONES, 10, false, null).map((o) => o.id)).toEqual([1, 3]);
  });

  it('offers every asset with "ver todos" or when no área is chosen', () => {
    expect(opcionesActivoSoporte(OPCIONES, 10, true, null).map((o) => o.id)).toEqual([1, 2, 3]);
    expect(opcionesActivoSoporte(OPCIONES, null, false, null).map((o) => o.id)).toEqual([1, 2, 3]);
  });

  it('keeps the chosen asset visible even when it is from another área', () => {
    expect(opcionesActivoSoporte(OPCIONES, 10, false, 2).map((o) => o.id)).toEqual([1, 2, 3]);
  });

  it('shows código · tipo · marca/modelo, with the serie and área below', () => {
    const [primera, , sinDatos] = opcionesActivoSoporte(OPCIONES, null, false, null);
    expect(primera).toMatchObject({ texto: 'ACT-1 · Impresora · HP M404', subtexto: 'Serie S1 · Área 10' });
    expect(sinDatos).toMatchObject({ texto: 'ACT-3 · Impresora', subtexto: 'Área 10' });
  });
});

describe('textoActivo', () => {
  it('uses the código when the asset is known, the id otherwise', () => {
    expect(textoActivo(7, new Map([[7, OPCION(7, 10)]]))).toBe('ACT-7 · Impresora · HP M404');
    expect(textoActivo(8, new Map())).toBe('Activo #8');
  });
});

describe('cambioActivo', () => {
  it('sends the asset only when the choice changed', () => {
    expect(cambioActivo(null, 5)).toBe(5);
    expect(cambioActivo(4, 5)).toBe(5);
    expect(cambioActivo(5, 5)).toBeUndefined();
    expect(cambioActivo(null, null)).toBeUndefined();
  });

  it('sends null to unlink a cleared asset', () => {
    expect(cambioActivo(4, null)).toBeNull();
  });
});

describe('insumos usados', () => {
  const usados: InsumoUsado[] = [
    { insumo_id: 1, codigo: 'TON-85A', nombre: 'Tóner HP 85A', unidad: 'unidad', cantidad: 1 },
    { insumo_id: 2, codigo: 'CAB-RJ45', nombre: 'Cable UTP', unidad: 'metro', cantidad: 3 },
  ];

  it('summarizes how many insumos the ticket used', () => {
    expect(resumenInsumos(undefined)).toBeNull();
    expect(resumenInsumos([])).toBeNull();
    expect(resumenInsumos(usados.slice(0, 1))).toBe('1 insumo');
    expect(resumenInsumos(usados)).toBe('2 insumos');
  });

  it('lists each line as "cantidad × nombre"', () => {
    expect(detalleInsumos(usados)).toEqual(['1 × Tóner HP 85A', '3 × Cable UTP (metros)']);
  });
});
