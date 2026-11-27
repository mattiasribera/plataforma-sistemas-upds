import type { OpcionBuscador } from '../../compartido/buscador.component';
import type { EstiloEstado } from '../../compartido/estado-chip.component';
import type { ArbolJerarquiaCompleto } from '../../core/jerarquia.service';
import type {
  Activo, ActivoDatos, EstadoActivo, EventoActivo, FilaImportacion, ReporteImportacion, TipoActivo,
} from '../../core/inventario.service';

/**
 * Office assets inventory: pure helpers (no Angular) shared by the list, the form, the ficha and
 * the CSV import. Values mirror the API (`horarios.activos`, migration 0050).
 */

export const TIPOS_ACTIVO: readonly { valor: TipoActivo; texto: string }[] = [
  { valor: 'pc', texto: 'PC de escritorio' },
  { valor: 'laptop', texto: 'Laptop' },
  { valor: 'impresora', texto: 'Impresora' },
  { valor: 'multifuncional', texto: 'Multifuncional' },
  { valor: 'proyector', texto: 'Proyector' },
  { valor: 'monitor', texto: 'Monitor' },
  { valor: 'red', texto: 'Equipo de red' },
  { valor: 'ups', texto: 'UPS' },
  { valor: 'otro', texto: 'Otro' },
];

export const NOMBRE_TIPO_ACTIVO = Object.fromEntries(TIPOS_ACTIVO.map((t) => [t.valor, t.texto])) as Record<TipoActivo, string>;

/** Chip map for `app-estado-chip [mapa]` (DESIGN.md §9.2) */
export const ESTILOS_ESTADO_ACTIVO: Record<EstadoActivo, EstiloEstado> = {
  operativo: { etiqueta: 'Operativo', tono: 'exito' },
  mantenimiento: { etiqueta: 'En mantenimiento', tono: 'aviso' },
  en_deposito: { etiqueta: 'En depósito', tono: 'neutro' },
  baja: { etiqueta: 'De baja', tono: 'error' },
};

export const ESTADOS_ACTIVO: readonly { valor: EstadoActivo; texto: string }[] = (
  ['operativo', 'mantenimiento', 'en_deposito', 'baja'] as const
).map((valor) => ({ valor, texto: ESTILOS_ESTADO_ACTIVO[valor].etiqueta }));

export interface FiltroActivos {
  texto: string;
  tipo: TipoActivo | null;
  estado: EstadoActivo | null;
  areaId: number | null;
  pagina: number;
  porPagina: number;
}

/** Query of `GET /activos`: only the active filters */
export function parametrosLista(f: FiltroActivos): Record<string, string | number> {
  const params: Record<string, string | number> = {};
  if (f.texto.trim()) params['texto'] = f.texto.trim();
  if (f.tipo) params['tipo'] = f.tipo;
  if (f.estado) params['estado'] = f.estado;
  if (f.areaId !== null) params['area_id'] = f.areaId;
  params['pagina'] = f.pagina;
  params['por_pagina'] = f.porPagina;
  return params;
}

/** Form state: texts as typed ('' = empty), dates ISO or null */
export interface BorradorActivo {
  codigo_activo: string;
  tipo: TipoActivo;
  marca: string;
  modelo: string;
  numero_serie: string;
  area_id: number | null;
  responsable: string;
  ubicacion: string;
  estado: EstadoActivo;
  fecha_compra: string | null;
  garantia_hasta: string | null;
  ip: string;
  mac: string;
  notas: string;
}

export function borradorVacio(): BorradorActivo {
  return {
    codigo_activo: '', tipo: 'pc', marca: '', modelo: '', numero_serie: '', area_id: null, responsable: '', ubicacion: '',
    estado: 'operativo', fecha_compra: null, garantia_hasta: null, ip: '', mac: '', notas: '',
  };
}

export function borradorDe(a: Activo): BorradorActivo {
  return {
    codigo_activo: a.codigo_activo, tipo: a.tipo, marca: a.marca ?? '', modelo: a.modelo ?? '', numero_serie: a.numero_serie ?? '',
    area_id: a.area_id, responsable: a.responsable ?? '', ubicacion: a.ubicacion ?? '', estado: a.estado,
    fecha_compra: a.fecha_compra, garantia_hasta: a.garantia_hasta, ip: a.ip ?? '', mac: a.mac ?? '', notas: a.notas ?? '',
  };
}

const MAC = /^([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}$/;

/** First problem of the form in Spanish, or null when it can be sent (the API validates again) */
export function validarBorrador(b: BorradorActivo): string | null {
  if (!b.codigo_activo.trim()) return 'Escribe el código de activo.';
  if (b.area_id === null) return 'Elige el área.';
  if (b.mac.trim() && !MAC.test(b.mac.trim())) return 'La MAC no es válida (ejemplo: AA:BB:CC:DD:EE:FF).';
  if (b.fecha_compra && b.garantia_hasta && b.garantia_hasta < b.fecha_compra) {
    return 'La garantía no puede terminar antes de la fecha de compra.';
  }
  return null;
}

const nulo = (texto: string): string | null => texto.trim() || null;

/** Body for the API (call after `validarBorrador`) */
export function datosActivo(b: BorradorActivo): ActivoDatos {
  return {
    codigo_activo: b.codigo_activo.trim(), tipo: b.tipo, marca: nulo(b.marca), modelo: nulo(b.modelo),
    numero_serie: nulo(b.numero_serie), area_id: b.area_id ?? 0, responsable: nulo(b.responsable), ubicacion: nulo(b.ubicacion),
    estado: b.estado, fecha_compra: b.fecha_compra, garantia_hasta: b.garantia_hasta, ip: nulo(b.ip), mac: nulo(b.mac),
    notas: nulo(b.notas),
  };
}

/** PATCH body: only the fields that differ from the stored asset */
export function cambiosActivo(original: Activo, datos: ActivoDatos): Partial<ActivoDatos> {
  const cambios: Partial<Record<keyof ActivoDatos, unknown>> = {};
  for (const clave of Object.keys(datos) as (keyof ActivoDatos)[]) {
    if (datos[clave] !== original[clave]) cambios[clave] = datos[clave];
  }
  return cambios as Partial<ActivoDatos>;
}

/** Address encoded in the QR label (opens the ficha) */
export function urlFicha(origen: string, id: number): string {
  return `${origen.replace(/\/+$/, '')}/inventario/activos/${id}`;
}

const CAMPOS: Record<string, string> = { estado: 'Estado', area: 'Área', responsable: 'Responsable' };
const ORIGENES: Record<string, string> = { importacion: 'importación CSV', sistema: 'sistema' };
const TIPOS_VENCIMIENTO: Record<string, string> = {
  licencia: 'Licencia', certificado: 'Certificado', garantia: 'Garantía', contrato: 'Contrato', dominio: 'Dominio', otro: 'Vencimiento',
};

function valorLegible(campo: string, valor: string | null): string {
  if (valor === null || valor === '') return '—';
  return campo === 'estado' ? (ESTILOS_ESTADO_ACTIVO[valor as EstadoActivo]?.etiqueta ?? valor) : valor;
}

function fechaCorta(iso: string): string {
  const [a, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${a}`;
}

/** Title and detail of one timeline event */
const TITULOS_INSUMO: Record<string, string> = { entrada: 'Insumo recibido', salida: 'Insumo usado', ajuste: 'Ajuste de insumo' };

export function textoEvento(e: EventoActivo): { titulo: string; detalle: string | null } {
  if (e.tipo === 'insumo') {
    const detalle = [e.detalle, e.valor_anterior].filter(Boolean).join(' · ');
    return { titulo: `${TITULOS_INSUMO[e.subtipo] ?? 'Insumo'}: ${e.titulo ?? ''}`, detalle: detalle || null };
  }
  if (e.tipo === 'atencion') return { titulo: `Atención de Soporte: ${e.titulo ?? ''}`, detalle: e.detalle };
  if (e.tipo === 'mantenimiento') return { titulo: `Mantenimiento preventivo: ${e.titulo ?? ''}`, detalle: e.detalle };
  if (e.tipo === 'vencimiento') {
    return {
      titulo: `${TIPOS_VENCIMIENTO[e.subtipo] ?? 'Vencimiento'}: ${e.titulo ?? ''}`,
      detalle: e.fecha ? `Vence el ${fechaCorta(e.fecha)}` : null,
    };
  }
  if (e.subtipo === 'alta') {
    const origen = e.estado ? ORIGENES[e.estado] : undefined;
    return { titulo: origen ? `Alta (${origen})` : 'Alta en el inventario', detalle: null };
  }
  const campo = CAMPOS[e.subtipo] ?? e.subtipo;
  return { titulo: `${campo}: ${valorLegible(e.subtipo, e.anterior)} → ${valorLegible(e.subtipo, e.nuevo)}`, detalle: null };
}

/** Link to the acta that moved the asset in a history row (emitted or annulled), else null */
export function actaEvento(e: EventoActivo): { etiqueta: string; ruta: (string | number)[] } | null {
  if (e.acta_id == null || !e.origen_acta) return null;
  const accion = { acta_anulacion: 'Anulación', acta_devolucion: 'Devolución', acta_emision: 'Entrega' }[e.origen_acta];
  return { etiqueta: e.acta_numero ? `${accion} ${e.acta_numero}` : `${accion} de acta`, ruta: ['/actas', e.acta_id] };
}

/** Rows of the import preview: errors first (or only them), each group in file order */
export function filasVistaPrevia(reporte: ReporteImportacion, soloErrores: boolean): FilaImportacion[] {
  const errores = reporte.filas.filter((f) => f.errores.length);
  return soloErrores ? errores : [...errores, ...reporte.filas.filter((f) => !f.errores.length)];
}

/**
 * Áreas for the pickers: name, `Sector › Dependencia` as subtext, sorted by name. Inactive áreas
 * only when asked (filters and labels of old assets), never offered for a new one.
 */
export function opcionesArea(arbol: ArbolJerarquiaCompleto, incluirInactivas = false): OpcionBuscador[] {
  const sectores = new Map(arbol.padres.map((p) => [p.id, p.nombre]));
  const dependencias = new Map(arbol.grupos.map((g) => [g.id, g.nombre]));
  return arbol.areas
    .filter((a) => incluirInactivas || a.activo)
    .map((a) => ({
      id: a.id,
      texto: a.nombre,
      subtexto: [sectores.get(a.grupo_padre_id), a.grupo_id === null ? undefined : dependencias.get(a.grupo_id)].filter(Boolean).join(' › '),
    }))
    .sort((x, y) => x.texto.localeCompare(y.texto, 'es'));
}
