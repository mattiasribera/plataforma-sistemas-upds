import { describe, expect, it } from 'vitest';
import type { Acta, OpcionActivoActa } from '../../core/actas.service';
import {
  ESTADOS_DESTINO, ESTILOS_TIPO_ACTA, cambiarTipo, payloadNuevaActa, textosActa,
  accionesActa, avisoStock, borradorDeActa, buscarOpciones, borradorVacioActa, ESTILOS_ESTADO_ACTA, firmaVacia, limitesTrazos, motivoNoDisponible,
  nombrePdf, parametrosActas, payloadActa, validarBorradorActa, validarMotivo,
} from './actas';

const ACTA: Acta = {
  id: 7, tipo: 'entrega', numero: null, anio: null, area_id: 3, area_nombre: 'Contabilidad', area_codigo: 'CONT', receptor_nombre: 'Ana Quispe',
  receptor_ci: '4455667', receptor_cargo: null, ubicacion_destino: 'Of. 2', emisor_id: 2, emisor_nombre: 'Diego', observaciones: null,
  estado: 'borrador', emitida_en: null, emitida_por: null, emitida_por_nombre: null, anulada_en: null, anulada_por: null,
  anulada_por_nombre: null, motivo_anulacion: null, firma_tipo: null, tiene_firma: false, created_at: '2026-10-14T10:00:00Z',
  updated_at: '2026-10-14T10:00:00Z', total_items: 2,
  items: [
    {
      id: 1, activo_id: 11, insumo_id: null, cantidad: 1, area_anterior_id: null, area_anterior_nombre: null, responsable_anterior: null,
      ubicacion_anterior: null, movimiento_id: null, codigo_activo: 'PC-01', activo_tipo: 'pc', marca: 'HP', modelo: 'ProDesk',
      numero_serie: 'SN1', activo_estado: 'operativo', insumo_codigo: null, insumo_nombre: null, unidad: null, stock: null, insumo_activo: null,
    },
    {
      id: 2, activo_id: null, insumo_id: 5, cantidad: 2, area_anterior_id: null, area_anterior_nombre: null, responsable_anterior: null,
      ubicacion_anterior: null, movimiento_id: null, codigo_activo: null, activo_tipo: null, marca: null, modelo: null, numero_serie: null,
      activo_estado: null, insumo_codigo: 'TON-85A', insumo_nombre: 'Tóner', unidad: 'unidad', stock: 4, insumo_activo: true,
    },
  ],
};

const OPCION: OpcionActivoActa = {
  id: 11, codigo_activo: 'PC-01', tipo: 'pc', marca: 'HP', modelo: null, numero_serie: null, estado: 'operativo', area_nombre: 'Depósito',
  acta_borrador_id: null,
};

describe('estados', () => {
  it('maps borrador to neutro, emitida to éxito and anulada to error', () => {
    expect(ESTILOS_ESTADO_ACTA.borrador.tono).toBe('neutro');
    expect(ESTILOS_ESTADO_ACTA.emitida.tono).toBe('exito');
    expect(ESTILOS_ESTADO_ACTA.anulada.tono).toBe('error');
  });
});

describe('parametrosActas', () => {
  it('sends only the active filters', () => {
    expect(parametrosActas({ texto: '  ana ', estado: null, areaId: null, desde: null, hasta: '2026-10-14', pagina: 2, porPagina: 20 }))
      .toEqual({ texto: 'ana', hasta: '2026-10-14', pagina: 2, por_pagina: 20 });
    expect(parametrosActas({ texto: '', estado: 'emitida', areaId: 3, desde: '2026-10-01', hasta: null, pagina: 1, porPagina: 20 }))
      .toEqual({ estado: 'emitida', area_id: 3, desde: '2026-10-01', pagina: 1, por_pagina: 20 });
  });
});

describe('borrador y payload', () => {
  it('rebuilds the form from an acta and builds the API body back', () => {
    const b = borradorDeActa(ACTA);
    expect(b.activos.map((a) => a.id)).toEqual([11]);
    expect(b.insumos).toEqual([{ id: 5, codigo: 'TON-85A', nombre: 'Tóner', unidad: 'unidad', stock: 4, cantidad: 2 }]);
    b.receptor_cargo = '  ';
    b.observaciones = ' Con cargador ';
    expect(payloadActa(b)).toEqual({
      area_id: 3, receptor_nombre: 'Ana Quispe', receptor_ci: '4455667', receptor_cargo: null, ubicacion_destino: 'Of. 2',
      observaciones: 'Con cargador', items: [{ activo_id: 11, cantidad: 1 }, { insumo_id: 5, cantidad: 2 }],
    });
  });

  it('validates the área, the receptor, the lengths and the amounts', () => {
    const b = borradorVacioActa();
    expect(validarBorradorActa(b)).toBe('Elige el área que recibe.');
    b.area_id = 3;
    b.receptor_nombre = 'A';
    expect(validarBorradorActa(b)).toBe('Escribe el nombre de quien recibe (al menos 2 caracteres).');
    b.receptor_nombre = 'Ana';
    b.receptor_ci = '1'.repeat(21);
    expect(validarBorradorActa(b)).toBe('El CI admite hasta 20 caracteres.');
    b.receptor_ci = '';
    expect(validarBorradorActa(b)).toBeNull();
    expect(validarBorradorActa(b, true)).toBe('Agrega al menos un activo o insumo para emitir el acta.');
    b.insumos = [{ id: 5, codigo: 'TON', nombre: 'Tóner', unidad: 'unidad', stock: 4, cantidad: 0 }];
    expect(validarBorradorActa(b)).toBe('La cantidad de TON debe ser un número entero mayor que 0.');
    b.insumos[0].cantidad = 1.5;
    expect(validarBorradorActa(b)).toBe('La cantidad de TON debe ser un número entero mayor que 0.');
    b.insumos[0].cantidad = 2;
    expect(validarBorradorActa(b, true)).toBeNull();
  });

  it('warns when the amount is above the stock', () => {
    expect(avisoStock({ id: 5, codigo: 'TON', nombre: 'Tóner', unidad: 'unidad', stock: 1, cantidad: 3 }))
      .toBe('Solo queda 1 unidad: no se podrá emitir hasta reponer.');
    expect(avisoStock({ id: 5, codigo: 'C', nombre: 'Cable', unidad: 'metro', stock: 0, cantidad: 1 }))
      .toBe('Solo quedan 0 metros: no se podrá emitir hasta reponer.');
    expect(avisoStock({ id: 5, codigo: 'TON', nombre: 'Tóner', unidad: 'unidad', stock: 3, cantidad: 3 })).toBeNull();
  });
});

describe('motivoNoDisponible', () => {
  it('says why an asset cannot be added', () => {
    expect(motivoNoDisponible(OPCION, null)).toBeNull();
    expect(motivoNoDisponible({ ...OPCION, estado: 'baja' }, null)).toBe('Está de baja');
    expect(motivoNoDisponible({ ...OPCION, acta_borrador_id: 9 }, null)).toBe('Ya está en el borrador #9');
    expect(motivoNoDisponible({ ...OPCION, acta_borrador_id: 9 }, 9)).toBeNull();
  });
});

describe('accionesActa', () => {
  it('offers the actions of each estado; annul only to the Jefe', () => {
    expect(accionesActa('borrador', true, false)).toEqual(['pdf', 'editar', 'emitir', 'eliminar']);
    expect(accionesActa('borrador', false, false)).toEqual(['pdf']);
    expect(accionesActa('emitida', true, false)).toEqual(['pdf', 'firma']);
    expect(accionesActa('emitida', true, true)).toEqual(['pdf', 'firma', 'anular']);
    expect(accionesActa('emitida', false, true)).toEqual(['pdf', 'anular']);
    expect(accionesActa('anulada', true, true)).toEqual(['pdf']);
  });

  it('names the PDF after the número', () => {
    expect(nombrePdf(ACTA)).toBe('borrador-acta-7.pdf');
    expect(nombrePdf({ ...ACTA, numero: 'ACTA-2026-004' })).toBe('ACTA-2026-004.pdf');
  });

  it('asks for a motivo of 3 to 300 characters', () => {
    expect(validarMotivo(' no ')).toBe('Escribe el motivo de la anulación (al menos 3 caracteres).');
    expect(validarMotivo('x'.repeat(301))).toBe('El motivo admite hasta 300 caracteres.');
    expect(validarMotivo('Área equivocada')).toBeNull();
  });
});

describe('firma', () => {
  it('is empty without strokes and crops to the strokes with a margin', () => {
    expect(firmaVacia([])).toBe(true);
    expect(firmaVacia([[]])).toBe(true);
    expect(limitesTrazos([], 4)).toBeNull();
    const trazos = [[{ x: 10, y: 20 }, { x: 50, y: 30 }], [{ x: 30, y: 60 }]];
    expect(firmaVacia(trazos)).toBe(false);
    expect(limitesTrazos(trazos, 4)).toEqual({ x: 6, y: 16, ancho: 48, alto: 48 });
    expect(limitesTrazos([[{ x: 2, y: 1 }]], 4)).toEqual({ x: 0, y: 0, ancho: 6, alto: 5 });
  });
});

describe('buscarOpciones', () => {
  it('matches every word against the given fields, without accents or case, up to a limit', () => {
    const opciones = [
      { id: 1, a: 'PC-0001', b: 'Dell Optiplex' },
      { id: 2, a: 'IMP-0002', b: 'Impresora Epson' },
      { id: 3, a: 'PC-0003', b: 'Lenovo ThinkCentre' },
    ];
    const campos = (o: { a: string; b: string | null }) => [o.a, o.b];
    expect(buscarOpciones(opciones, 'pc', campos, 8).map((o) => o.id)).toEqual([1, 3]);
    expect(buscarOpciones(opciones, 'IMPRESÓRA epson', campos, 8).map((o) => o.id)).toEqual([2]);
    expect(buscarOpciones(opciones, 'pc', campos, 1).map((o) => o.id)).toEqual([1]);
    expect(buscarOpciones(opciones, '  ', campos, 8)).toEqual([]);
  });
});

describe('actas de devolución', () => {
  const linea = { id: 11, codigo: 'PC-01', tipo: 'pc' as const, descripcion: 'HP' };

  it('labels the tipos and the destination states', () => {
    expect(ESTILOS_TIPO_ACTA.entrega.etiqueta).toBe('Entrega');
    expect(ESTILOS_TIPO_ACTA.devolucion.etiqueta).toBe('Devolución');
    expect(ESTADOS_DESTINO.map((e) => [e.valor, e.texto])).toEqual([['en_deposito', 'En depósito'], ['baja', 'Baja']]);
    expect(textosActa('devolucion').persona).toBe('Quien devuelve');
    expect(textosActa('entrega').persona).toBe('Quien recibe');
    expect(textosActa('devolucion').titulo).toBe('Acta de devolución');
  });

  it('switching to devolución drops the insumos and asks for a destination; back to entrega clears it', () => {
    const b = { ...borradorVacioActa(), activos: [{ ...linea, estado_destino: null }],
      insumos: [{ id: 5, codigo: 'T1', nombre: 'Tóner', unidad: 'unidad' as const, stock: 3, cantidad: 1 }] };
    const dev = cambiarTipo(b, 'devolucion');
    expect(dev.tipo).toBe('devolucion');
    expect(dev.insumos).toEqual([]);
    expect(dev.activos[0].estado_destino).toBe('en_deposito');
    const ent = cambiarTipo({ ...dev, activos: [{ ...linea, estado_destino: 'baja' }] }, 'entrega');
    expect(ent.activos[0].estado_destino).toBeNull();
  });

  it('validates a devolución: assets only, each with a destination', () => {
    const base = { ...borradorVacioActa('devolucion'), area_id: 3, receptor_nombre: 'Carla Rojas' };
    expect(validarBorradorActa({ ...base, activos: [{ ...linea, estado_destino: null }] }))
      .toBe('Elige el estado destino de cada activo devuelto.');
    expect(validarBorradorActa({ ...base, insumos: [{ id: 5, codigo: 'T1', nombre: 'T', unidad: 'unidad', stock: 1, cantidad: 1 }] }))
      .toBe('Un acta de devolución solo lleva activos.');
    expect(validarBorradorActa({ ...base, area_id: null })).toBe('Elige el área de destino (p. ej., depósito).');
    expect(validarBorradorActa({ ...base, receptor_nombre: 'C' })).toBe('Escribe el nombre de quien devuelve (al menos 2 caracteres).');
    expect(validarBorradorActa({ ...base, activos: [{ ...linea, estado_destino: 'baja' }] }, true)).toBeNull();
  });

  it('sends the tipo and each estado destino; an entrega sends none', () => {
    const dev = { ...borradorVacioActa('devolucion'), area_id: 3, receptor_nombre: 'Carla', activos: [{ ...linea, estado_destino: 'baja' as const }] };
    const p = payloadNuevaActa(dev);
    expect(p.tipo).toBe('devolucion');
    expect('tipo' in payloadActa(dev)).toBe(false);
    expect(p.items).toEqual([{ activo_id: 11, cantidad: 1, estado_destino: 'baja' }]);
    const ent = payloadNuevaActa({ ...borradorVacioActa(), area_id: 3, receptor_nombre: 'Ana', activos: [{ ...linea, estado_destino: null }] });
    expect(ent.tipo).toBe('entrega');
    expect(ent.items).toEqual([{ activo_id: 11, cantidad: 1 }]);
  });

  it('filters the list by tipo and reads a devolución back into the form', () => {
    expect(parametrosActas({ texto: '', estado: null, tipo: 'devolucion', areaId: null, desde: null, hasta: null, pagina: 1, porPagina: 20 }))
      .toEqual({ tipo: 'devolucion', pagina: 1, por_pagina: 20 });
    const acta: Acta = { ...ACTA, tipo: 'devolucion', items: [{ ...ACTA.items![0], estado_destino: 'en_deposito' }] };
    const b = borradorDeActa(acta);
    expect(b.tipo).toBe('devolucion');
    expect(b.activos[0].estado_destino).toBe('en_deposito');
  });
});
