import { describe, expect, it } from 'vitest';
import type { Activo, EventoActivo, ReporteImportacion } from '../../core/inventario.service';
import {
  actaEvento, borradorDe, borradorVacio, cambiosActivo, datosActivo, ESTADOS_ACTIVO, ESTILOS_ESTADO_ACTIVO, filasVistaPrevia, opcionesArea, parametrosLista,
  textoEvento, TIPOS_ACTIVO, urlFicha, validarBorrador,
} from './inventario';

const ACTIVO: Activo = {
  id: 7, codigo_activo: 'UPDS-0007', tipo: 'impresora', marca: 'Epson', modelo: 'L3250', numero_serie: null, area_id: 3,
  area_nombre: 'Caja', area_codigo: 'caja', responsable: 'Ana', ubicacion: null, estado: 'operativo', fecha_compra: '2024-01-10',
  garantia_hasta: null, ip: null, mac: null, notas: null, created_at: '2026-10-14T10:00:00Z', updated_at: '2026-10-14T10:00:00Z',
};

describe('estados y tipos de activo', () => {
  it('maps every estado to its chip tone and Spanish label', () => {
    expect(ESTILOS_ESTADO_ACTIVO.operativo).toEqual({ etiqueta: 'Operativo', tono: 'exito' });
    expect(ESTILOS_ESTADO_ACTIVO.mantenimiento.tono).toBe('aviso');
    expect(ESTILOS_ESTADO_ACTIVO.en_deposito).toEqual({ etiqueta: 'En depósito', tono: 'neutro' });
    expect(ESTILOS_ESTADO_ACTIVO.baja.tono).toBe('error');
    expect(ESTADOS_ACTIVO.map((e) => e.valor)).toEqual(['operativo', 'mantenimiento', 'en_deposito', 'baja']);
  });

  it('lists the nine tipos of the API with labels', () => {
    expect(TIPOS_ACTIVO).toHaveLength(9);
    expect(TIPOS_ACTIVO.find((t) => t.valor === 'ups')?.texto).toBe('UPS');
    expect(TIPOS_ACTIVO.find((t) => t.valor === 'red')?.texto).toBe('Equipo de red');
  });
});

describe('parametrosLista', () => {
  it('sends only the active filters, the search trimmed', () => {
    expect(parametrosLista({ texto: '  hp  ', tipo: null, estado: 'baja', areaId: null, pagina: 2, porPagina: 25 }))
      .toEqual({ texto: 'hp', estado: 'baja', pagina: 2, por_pagina: 25 });
    expect(parametrosLista({ texto: '', tipo: 'pc', estado: null, areaId: 4, pagina: 1, porPagina: 50 }))
      .toEqual({ tipo: 'pc', area_id: 4, pagina: 1, por_pagina: 50 });
  });
});

describe('borrador del formulario', () => {
  it('validates required fields, MAC and warranty dates in Spanish', () => {
    const b = borradorVacio();
    expect(validarBorrador(b)).toBe('Escribe el código de activo.');
    b.codigo_activo = ' A-1 ';
    expect(validarBorrador(b)).toBe('Elige el área.');
    b.area_id = 3;
    expect(validarBorrador(b)).toBeNull();
    b.mac = 'zz';
    expect(validarBorrador(b)).toContain('MAC');
    b.mac = 'aa-bb-cc-dd-ee-ff';
    b.fecha_compra = '2025-05-01';
    b.garantia_hasta = '2025-04-01';
    expect(validarBorrador(b)).toContain('garantía');
  });

  it('trims texts and sends blanks as null', () => {
    const b = { ...borradorVacio(), codigo_activo: ' A-1 ', area_id: 3, marca: '  ', modelo: ' X1 ' };
    const datos = datosActivo(b);
    expect(datos.codigo_activo).toBe('A-1');
    expect(datos.marca).toBeNull();
    expect(datos.modelo).toBe('X1');
    expect(datos.estado).toBe('operativo');
  });

  it('round-trips an asset and patches only what changed', () => {
    const b = borradorDe(ACTIVO);
    expect(cambiosActivo(ACTIVO, datosActivo(b))).toEqual({});
    b.estado = 'mantenimiento';
    b.area_id = 9;
    b.responsable = '';
    expect(cambiosActivo(ACTIVO, datosActivo(b))).toEqual({ estado: 'mantenimiento', area_id: 9, responsable: null });
  });
});

describe('ficha', () => {
  it('builds the QR address of the asset page', () => {
    expect(urlFicha('https://app.example.com', 12)).toBe('https://app.example.com/inventario/activos/12');
    expect(urlFicha('http://127.0.0.1:4213/', 3)).toBe('http://127.0.0.1:4213/inventario/activos/3');
  });

  it('describes timeline events in Spanish', () => {
    const base: EventoActivo = {
      tipo: 'historial', id: 1, en: '2026-10-14T10:00:00Z', subtipo: 'estado', titulo: null, detalle: null, estado: 'manual',
      anterior: 'operativo', nuevo: 'baja', por: 'Ana', fecha: null,
    };
    expect(textoEvento(base)).toEqual({ titulo: 'Estado: Operativo → De baja', detalle: null });
    expect(textoEvento({ ...base, subtipo: 'area', anterior: 'Caja', nuevo: 'Rectorado' }).titulo).toBe('Área: Caja → Rectorado');
    expect(textoEvento({ ...base, subtipo: 'responsable', anterior: null, nuevo: 'Luis' }).titulo).toBe('Responsable: — → Luis');
    expect(textoEvento({ ...base, subtipo: 'alta', estado: 'importacion', anterior: null, nuevo: 'operativo' }).titulo)
      .toBe('Alta (importación CSV)');
    expect(textoEvento({ ...base, tipo: 'atencion', subtipo: 'Hardware', titulo: 'No imprime', detalle: 'Rodillo', estado: 'resuelta' }))
      .toEqual({ titulo: 'Atención de Soporte: No imprime', detalle: 'Rodillo' });
    expect(textoEvento({ ...base, tipo: 'vencimiento', subtipo: 'garantia', titulo: 'Garantía HP', estado: 'en_30', fecha: '2026-11-01' }))
      .toEqual({ titulo: 'Garantía: Garantía HP', detalle: 'Vence el 01/11/2026' });
    const insumo: EventoActivo = {
      ...base, tipo: 'insumo', subtipo: 'salida', titulo: 'Tóner 85A (TON-85A)', detalle: '1 unidad', estado: null,
      valor_anterior: 'Atención #55', valor_nuevo: '55',
    };
    expect(textoEvento(insumo)).toEqual({ titulo: 'Insumo usado: Tóner 85A (TON-85A)', detalle: '1 unidad · Atención #55' });
    expect(textoEvento({ ...insumo, subtipo: 'entrada', valor_anterior: null, valor_nuevo: null }))
      .toEqual({ titulo: 'Insumo recibido: Tóner 85A (TON-85A)', detalle: '1 unidad' });
    expect(textoEvento({ ...base, tipo: 'mantenimiento', subtipo: 'registro', titulo: 'Limpieza de cabezal', detalle: 'Cabezal limpio', estado: null }))
      .toEqual({ titulo: 'Mantenimiento preventivo: Limpieza de cabezal', detalle: 'Cabezal limpio' });
  });
});

describe('vista previa de la importación', () => {
  const reporte: ReporteImportacion = {
    total: 3, validas: 2, con_errores: 1, importados: 0,
    filas: [
      { fila: 2, codigo_activo: 'A', estado: 'ok', errores: [] },
      { fila: 3, codigo_activo: 'B', estado: 'error', errores: ['Tipo no válido'] },
      { fila: 4, codigo_activo: 'C', estado: 'ok', errores: [] },
    ],
  };

  it('puts the rows with errors first, or only them', () => {
    expect(filasVistaPrevia(reporte, false).map((f) => f.fila)).toEqual([3, 2, 4]);
    expect(filasVistaPrevia(reporte, true).map((f) => f.fila)).toEqual([3]);
  });
});

describe('opcionesArea', () => {
  it('names each área with its sector and dependencia, active ones by default', () => {
    const arbol = {
      padres: [{ id: 1, nombre: 'Administración', codigo: 'adm', descripcion: null, orden: 1 }],
      grupos: [{ id: 5, grupo_padre_id: 1, nombre: 'Finanzas', codigo: 'fin', activo: true }],
      areas: [
        { id: 10, grupo_padre_id: 1, grupo_id: 5, nombre: 'Tesorería', codigo: 'tes', activo: true, criticidad: 2 },
        { id: 11, grupo_padre_id: 1, grupo_id: null, nombre: 'Archivo', codigo: 'arc', activo: true, criticidad: 2 },
        { id: 12, grupo_padre_id: 1, grupo_id: null, nombre: 'Antigua', codigo: 'ant', activo: false, criticidad: 2 },
      ],
    };
    expect(opcionesArea(arbol)).toEqual([
      { id: 11, texto: 'Archivo', subtexto: 'Administración' },
      { id: 10, texto: 'Tesorería', subtexto: 'Administración › Finanzas' },
    ]);
    expect(opcionesArea(arbol, true).map((o) => o.id)).toEqual([12, 11, 10]);
  });

  it('links the history rows moved by an acta to that acta', () => {
    const base: EventoActivo = {
      tipo: 'historial', id: 1, en: '2026-10-14T10:00:00Z', subtipo: 'area', titulo: null, detalle: null, estado: 'acta_emision',
      anterior: 'Caja', nuevo: 'Rectorado', por: 'Ana', fecha: null, acta_id: 7, acta_numero: 'ACTA-2026-001', origen_acta: 'acta_emision',
    };
    expect(actaEvento(base)).toEqual({ etiqueta: 'Entrega ACTA-2026-001', ruta: ['/actas', 7] });
    expect(actaEvento({ ...base, estado: 'acta_anulacion', origen_acta: 'acta_anulacion' }))
      .toEqual({ etiqueta: 'Anulación ACTA-2026-001', ruta: ['/actas', 7] });
    expect(actaEvento({ ...base, acta_numero: null })).toEqual({ etiqueta: 'Entrega de acta', ruta: ['/actas', 7] });
    expect(actaEvento({ ...base, estado: 'acta_devolucion', origen_acta: 'acta_devolucion' }))
      .toEqual({ etiqueta: 'Devolución ACTA-2026-001', ruta: ['/actas', 7] });
    expect(actaEvento({ ...base, estado: 'manual', acta_id: null, acta_numero: null, origen_acta: null })).toBeNull();
    expect(actaEvento({ ...base, acta_id: undefined, acta_numero: undefined, origen_acta: undefined })).toBeNull();
    expect(textoEvento(base).titulo).toBe('Área: Caja → Rectorado');
  });
});
