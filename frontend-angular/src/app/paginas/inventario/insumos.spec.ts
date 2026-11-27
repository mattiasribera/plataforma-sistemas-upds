import { describe, expect, it } from 'vitest';
import type { Insumo, MovimientoInsumo } from '../../core/insumos.service';
import {
  borradorDeInsumo, borradorMovimiento, borradorVacioInsumo, cambiosInsumo, cantidadConUnidad, datosInsumo, estiloStock, lineasInsumoResolver,
  parametrosInsumos, parametrosMovimientos, payloadMovimiento, stockResultante, textoMovimiento, TIPOS_INSUMO, UMBRAL_AVISO_STOCK, UNIDADES_INSUMO, validarBorradorInsumo,
  validarLineasInsumo, validarMovimiento,
} from './insumos';

const INSUMO: Insumo = {
  id: 4, codigo: 'TON-85A', nombre: 'Tóner HP 85A', tipo: 'toner', unidad: 'unidad', stock_minimo: 4, compatible_con: 'P1102', notas: null,
  activo: true, created_at: '2026-10-14T10:00:00Z', updated_at: '2026-10-14T10:00:00Z', stock: 10, bajo_minimo: false,
};

describe('catálogo', () => {
  it('lists the tipos and unidades of the API with Spanish labels', () => {
    expect(TIPOS_INSUMO.map((t) => t.valor)).toEqual(['toner', 'cable', 'repuesto', 'periferico', 'otro']);
    expect(TIPOS_INSUMO.find((t) => t.valor === 'periferico')?.texto).toBe('Periférico');
    expect(UNIDADES_INSUMO.map((u) => u.valor)).toEqual(['unidad', 'metro', 'rollo', 'caja', 'paquete']);
  });

  it('writes an amount with its unit, singular or plural', () => {
    expect(cantidadConUnidad(1, 'unidad')).toBe('1 unidad');
    expect(cantidadConUnidad(0, 'unidad')).toBe('0 unidades');
    expect(cantidadConUnidad(-1, 'metro')).toBe('-1 metro');
    expect(cantidadConUnidad(3, 'caja')).toBe('3 cajas');
  });
});

describe('estiloStock', () => {
  it('is error below the mínimo, aviso up to mínimo × 1.25, éxito above', () => {
    expect(UMBRAL_AVISO_STOCK).toBe(1.25);
    expect(estiloStock({ ...INSUMO, stock: 3 })).toEqual({ etiqueta: 'Bajo mínimo', tono: 'error' });
    expect(estiloStock({ ...INSUMO, stock: 4 }).tono).toBe('aviso');
    expect(estiloStock({ ...INSUMO, stock: 5 }).tono).toBe('aviso');
    expect(estiloStock({ ...INSUMO, stock: 6 })).toEqual({ etiqueta: 'Con stock', tono: 'exito' });
  });

  it('is neutro when inactive and aviso when empty without a mínimo', () => {
    expect(estiloStock({ ...INSUMO, stock: 0, activo: false })).toEqual({ etiqueta: 'Inactivo', tono: 'neutro' });
    expect(estiloStock({ ...INSUMO, stock: 0, stock_minimo: 0 })).toEqual({ etiqueta: 'Sin stock', tono: 'aviso' });
    expect(estiloStock({ ...INSUMO, stock: 2, stock_minimo: 0 }).tono).toBe('exito');
  });
});

describe('parametrosInsumos', () => {
  it('sends only the active filters', () => {
    expect(parametrosInsumos({ texto: ' hp ', tipo: null, bajoMinimo: true, inactivos: false, pagina: 1, porPagina: 50 }))
      .toEqual({ texto: 'hp', bajo_minimo: 'true', pagina: 1, por_pagina: 50 });
    expect(parametrosInsumos({ texto: '', tipo: 'cable', bajoMinimo: false, inactivos: true, pagina: 2, porPagina: 20 }))
      .toEqual({ tipo: 'cable', incluir_inactivos: 'true', pagina: 2, por_pagina: 20 });
  });
});

describe('parametrosMovimientos', () => {
  it('sends only the active filters of the global ledger', () => {
    expect(parametrosMovimientos({
      tipo: null, desde: null, hasta: null, areaId: null, activoId: null, atencionId: null, pagina: 1, porPagina: 50,
    })).toEqual({ pagina: 1, por_pagina: 50 });
    expect(parametrosMovimientos({
      tipo: 'salida', desde: '2026-10-01', hasta: '2026-10-16', areaId: 3, activoId: 7, atencionId: 55, pagina: 2, porPagina: 20,
    })).toEqual({ tipo: 'salida', desde: '2026-10-01', hasta: '2026-10-16', area_id: 3, activo_id: 7, atencion_id: 55, pagina: 2, por_pagina: 20 });
  });
});

describe('borrador del insumo', () => {
  it('validates required fields in Spanish', () => {
    expect(validarBorradorInsumo(borradorVacioInsumo())).toBe('Escribe el código del insumo.');
    expect(validarBorradorInsumo({ ...borradorVacioInsumo(), codigo: 'X' })).toBe('El nombre debe tener al menos 2 caracteres.');
    expect(validarBorradorInsumo({ ...borradorVacioInsumo(), codigo: 'X', nombre: 'Cable', stock_minimo: -1 }))
      .toBe('El mínimo debe ser un número entero de 0 o más.');
    expect(validarBorradorInsumo({ ...borradorVacioInsumo(), codigo: 'X', nombre: 'Cable', stock_minimo: 2 })).toBeNull();
  });

  it('builds the body (blank texts as null) and the PATCH diff', () => {
    const b = { ...borradorDeInsumo(INSUMO), nombre: '  Tóner 85A ', notas: '  ', stock_minimo: 5 };
    const datos = datosInsumo(b);
    expect(datos).toMatchObject({ codigo: 'TON-85A', nombre: 'Tóner 85A', notas: null, stock_minimo: 5, activo: true });
    expect(cambiosInsumo(INSUMO, datos)).toEqual({ nombre: 'Tóner 85A', stock_minimo: 5 });
  });
});

describe('movimientos', () => {
  it('validates cantidad sign rules and the ajuste motivo', () => {
    expect(validarMovimiento({ ...borradorMovimiento('entrada'), cantidad: 0 })).toBe('La cantidad debe ser mayor a 0.');
    expect(validarMovimiento({ ...borradorMovimiento('salida'), cantidad: null })).toBe('La cantidad debe ser mayor a 0.');
    expect(validarMovimiento({ ...borradorMovimiento('salida'), cantidad: 1.5 })).toBe('La cantidad debe ser un número entero.');
    expect(validarMovimiento({ ...borradorMovimiento('ajuste'), cantidad: 0, motivo: 'Conteo' })).toBe('El ajuste no puede ser 0.');
    expect(validarMovimiento({ ...borradorMovimiento('ajuste'), cantidad: -2, motivo: ' ' })).toBe('Escribe el motivo del ajuste.');
    expect(validarMovimiento({ ...borradorMovimiento('ajuste'), cantidad: -2, motivo: 'Conteo' })).toBeNull();
  });

  it('warns before a salida above the stock', () => {
    expect(validarMovimiento({ ...borradorMovimiento('salida'), cantidad: 5 }, { stock: 2, unidad: 'unidad' }))
      .toBe('Stock insuficiente: quedan 2 unidades.');
    expect(validarMovimiento({ ...borradorMovimiento('ajuste'), cantidad: -5, motivo: 'Faltante' }, { stock: 2, unidad: 'unidad' })).toBeNull();
  });

  it('builds the payload with only the filled optional fields and previews the stock', () => {
    const b = { ...borradorMovimiento('salida'), cantidad: 3, area_id: 9, referencia: ' OT-5 ', motivo: '' };
    expect(payloadMovimiento(b)).toEqual({ tipo_movimiento: 'salida', cantidad: 3, area_id: 9, referencia: 'OT-5' });
    expect(stockResultante(10, b)).toBe(7);
    expect(stockResultante(10, { ...b, tipo: 'ajuste', cantidad: -4 })).toBe(6);
    expect(stockResultante(10, { ...b, cantidad: null })).toBe(10);
  });

  it('describes a movement of the history', () => {
    const m: MovimientoInsumo = {
      id: 1, insumo_id: 4, insumo_codigo: 'TON-85A', insumo_nombre: 'Tóner', unidad: 'unidad', tipo_movimiento: 'salida', cantidad: 2, delta: -2,
      area_id: 3, area_nombre: 'Caja', activo_id: 7, activo_codigo: 'UPDS-7', atencion_id: 55, motivo: 'Atención #55', referencia: null,
      usuario_id: 2, por: 'Diego', created_at: '2026-10-14T10:00:00Z',
    };
    expect(textoMovimiento(m)).toEqual({ titulo: 'Salida −2 unidades', detalle: 'Caja · Activo UPDS-7 · Atención #55' });
    expect(textoMovimiento({ ...m, tipo_movimiento: 'entrada', cantidad: 5, delta: 5, area_nombre: null, activo_codigo: null, atencion_id: null,
      motivo: null, referencia: 'FAC-1' })).toEqual({ titulo: 'Entrada +5 unidades', detalle: 'Ref. FAC-1' });
    expect(textoMovimiento({ ...m, tipo_movimiento: 'ajuste', cantidad: 1, delta: 1, area_nombre: null, activo_codigo: null, atencion_id: null,
      motivo: 'Conteo' }).titulo).toBe('Ajuste +1 unidad');
  });
});

describe('insumos usados al resolver', () => {
  const stock = new Map([[4, { stock: 3, unidad: 'unidad' as const, nombre: 'Tóner' }]]);

  it('accepts no lines and drops empty ones', () => {
    expect(validarLineasInsumo([], stock)).toBeNull();
    expect(lineasInsumoResolver([{ insumo_id: null, cantidad: 1 }, { insumo_id: 4, cantidad: 2 }])).toEqual([{ insumo_id: 4, cantidad: 2 }]);
  });

  it('refuses incomplete, repeated, over-stock and too many lines', () => {
    expect(validarLineasInsumo([{ insumo_id: 4, cantidad: 0 }], stock)).toBe('Indica una cantidad mayor a 0 para cada insumo.');
    expect(validarLineasInsumo([{ insumo_id: 4, cantidad: 1 }, { insumo_id: 4, cantidad: 1 }], stock))
      .toBe('No repitas un insumo: suma las cantidades en una sola línea.');
    expect(validarLineasInsumo([{ insumo_id: 4, cantidad: 4 }], stock)).toBe('Stock insuficiente de Tóner: quedan 3 unidades.');
    expect(validarLineasInsumo(Array.from({ length: 11 }, (_, i) => ({ insumo_id: i + 10, cantidad: 1 })), stock))
      .toBe('Registra como máximo 10 insumos por atención.');
    expect(validarLineasInsumo([{ insumo_id: 4, cantidad: 3 }, { insumo_id: null, cantidad: 1 }], stock)).toBeNull();
  });
});
