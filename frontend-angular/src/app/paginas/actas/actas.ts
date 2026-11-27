import type { EstiloEstado } from '../../compartido/estado-chip.component';
import type { Acta, ActaDatos, EstadoActa, EstadoDestino, ItemActaDatos, OpcionActivoActa, TipoActa } from '../../core/actas.service';
import type { TipoActivo } from '../../core/inventario.service';
import type { UnidadInsumo } from '../../core/insumos.service';
import { cantidadConUnidad } from '../inventario/insumos';

/**
 * Actas de entrega: pure helpers (no Angular) shared by the list, the detail, the draft form and
 * the signature pad. Values mirror the API (`horarios.actas`, migration 0052).
 */

/** Chip map for `app-estado-chip [mapa]` (DESIGN.md §9.2) */
export const ESTILOS_ESTADO_ACTA: Record<EstadoActa, EstiloEstado> = {
  borrador: { etiqueta: 'Borrador', tono: 'neutro' },
  emitida: { etiqueta: 'Emitida', tono: 'exito' },
  anulada: { etiqueta: 'Anulada', tono: 'error' },
};

export const ESTADOS_ACTA: readonly { valor: EstadoActa; texto: string }[] = (['borrador', 'emitida', 'anulada'] as const).map(
  (valor) => ({ valor, texto: ESTILOS_ESTADO_ACTA[valor].etiqueta }),
);

/** Chip of the tipo (`[estado]="a.tipo" [mapa]="estilosTipo"`) */
export const ESTILOS_TIPO_ACTA: Record<TipoActa, EstiloEstado> = {
  entrega: { etiqueta: 'Entrega', tono: 'info' },
  devolucion: { etiqueta: 'Devolución', tono: 'progreso' },
};

export const TIPOS_ACTA: readonly { valor: TipoActa; texto: string }[] = (['entrega', 'devolucion'] as const).map(
  (valor) => ({ valor, texto: ESTILOS_TIPO_ACTA[valor].etiqueta }),
);

export const ESTADOS_DESTINO: readonly { valor: EstadoDestino; texto: string }[] = [
  { valor: 'en_deposito', texto: 'En depósito' },
  { valor: 'baja', texto: 'Baja' },
];

export function textoEstadoDestino(e: EstadoDestino | null | undefined): string {
  return ESTADOS_DESTINO.find((x) => x.valor === e)?.texto ?? '';
}

/** Words that change with the tipo: in a devolución the receptor fields are who RETURNS */
export interface TextosActa {
  titulo: string;
  area: string;
  persona: string;
  emisor: string;
  lineas: string;
  firma: string;
}

const TEXTOS: Record<TipoActa, TextosActa> = {
  entrega: {
    titulo: 'Acta de entrega', area: 'Área que recibe', persona: 'Quien recibe', emisor: 'Entrega', lineas: 'Lo que se entrega',
    firma: 'Firma de quien recibe',
  },
  devolucion: {
    titulo: 'Acta de devolución', area: 'Área de destino', persona: 'Quien devuelve', emisor: 'Recibe (Sistemas)',
    lineas: 'Lo que se devuelve', firma: 'Firma de quien devuelve',
  },
};

export function textosActa(tipo: TipoActa | null | undefined): TextosActa {
  return TEXTOS[tipo ?? 'entrega'];
}

export interface FiltroActas {
  texto: string;
  estado: EstadoActa | null;
  tipo?: TipoActa | null;
  areaId: number | null;
  /** La Paz days (ISO) */
  desde: string | null;
  hasta: string | null;
  pagina: number;
  porPagina: number;
}

/** Query of `GET /actas`: only the active filters */
export function parametrosActas(f: FiltroActas): Record<string, string | number> {
  const params: Record<string, string | number> = {};
  if (f.texto.trim()) params['texto'] = f.texto.trim();
  if (f.estado) params['estado'] = f.estado;
  if (f.tipo) params['tipo'] = f.tipo;
  if (f.areaId !== null) params['area_id'] = f.areaId;
  if (f.desde) params['desde'] = f.desde;
  if (f.hasta) params['hasta'] = f.hasta;
  params['pagina'] = f.pagina;
  params['por_pagina'] = f.porPagina;
  return params;
}

/** An asset line of the form (what the picker showed) */
export interface LineaActivo {
  id: number;
  codigo: string;
  tipo: TipoActivo | null;
  descripcion: string;
  /** Devolución only: where the asset goes */
  estado_destino?: EstadoDestino | null;
}

/** An insumo line of the form, with the stock known when it was picked */
export interface LineaInsumo {
  id: number;
  codigo: string;
  nombre: string;
  unidad: UnidadInsumo;
  stock: number;
  cantidad: number;
}

/** Form state: texts as typed ('' = empty) */
export interface BorradorActa {
  tipo: TipoActa;
  area_id: number | null;
  receptor_nombre: string;
  receptor_ci: string;
  receptor_cargo: string;
  ubicacion_destino: string;
  observaciones: string;
  activos: LineaActivo[];
  insumos: LineaInsumo[];
}

export function borradorVacioActa(tipo: TipoActa = 'entrega'): BorradorActa {
  return {
    tipo, area_id: null, receptor_nombre: '', receptor_ci: '', receptor_cargo: '', ubicacion_destino: '', observaciones: '',
    activos: [], insumos: [],
  };
}

export function descripcionActivo(a: { marca: string | null; modelo: string | null; numero_serie: string | null }): string {
  const marca = [a.marca, a.modelo].filter(Boolean).join(' ');
  return [marca, a.numero_serie ? `S/N ${a.numero_serie}` : ''].filter(Boolean).join(' · ');
}

export function borradorDeActa(a: Acta): BorradorActa {
  const items = a.items ?? [];
  return {
    tipo: a.tipo,
    area_id: a.area_id,
    receptor_nombre: a.receptor_nombre,
    receptor_ci: a.receptor_ci ?? '',
    receptor_cargo: a.receptor_cargo ?? '',
    ubicacion_destino: a.ubicacion_destino ?? '',
    observaciones: a.observaciones ?? '',
    activos: items
      .filter((i) => i.activo_id !== null)
      .map((i) => ({
        id: i.activo_id!, codigo: i.codigo_activo ?? '', tipo: i.activo_tipo, descripcion: descripcionActivo(i),
        estado_destino: i.estado_destino ?? null,
      })),
    insumos: items
      .filter((i) => i.insumo_id !== null)
      .map((i) => ({
        id: i.insumo_id!, codigo: i.insumo_codigo ?? '', nombre: i.insumo_nombre ?? '', unidad: i.unidad ?? 'unidad',
        stock: i.stock ?? 0, cantidad: i.cantidad,
      })),
  };
}

const LIMITES: readonly [keyof BorradorActa, number, string][] = [
  ['receptor_nombre', 120, 'El nombre del receptor admite hasta 120 caracteres.'],
  ['receptor_ci', 20, 'El CI admite hasta 20 caracteres.'],
  ['receptor_cargo', 120, 'El cargo admite hasta 120 caracteres.'],
  ['ubicacion_destino', 120, 'La ubicación admite hasta 120 caracteres.'],
  ['observaciones', 1000, 'Las observaciones admiten hasta 1000 caracteres.'],
];

/**
 * The form in the other tipo: a devolución carries assets only (insumo lines are dropped) and each
 * asset starts "En depósito"; an entrega has no estado destino.
 */
export function cambiarTipo(b: BorradorActa, tipo: TipoActa): BorradorActa {
  if (tipo === 'devolucion') {
    return { ...b, tipo, insumos: [], activos: b.activos.map((a) => ({ ...a, estado_destino: a.estado_destino ?? 'en_deposito' })) };
  }
  return { ...b, tipo, activos: b.activos.map((a) => ({ ...a, estado_destino: null })) };
}

/** First problem of the form (Spanish), or null. `paraEmitir`: also needs a line. */
export function validarBorradorActa(b: BorradorActa, paraEmitir = false): string | null {
  const devolucion = b.tipo === 'devolucion';
  if (b.area_id === null) return devolucion ? 'Elige el área de destino (p. ej., depósito).' : 'Elige el área que recibe.';
  if (b.receptor_nombre.trim().length < 2) {
    return `Escribe el nombre de quien ${devolucion ? 'devuelve' : 'recibe'} (al menos 2 caracteres).`;
  }
  if (devolucion && b.insumos.length) return 'Un acta de devolución solo lleva activos.';
  if (devolucion && b.activos.some((a) => !a.estado_destino)) return 'Elige el estado destino de cada activo devuelto.';
  for (const [campo, max, mensaje] of LIMITES) {
    if (String(b[campo]).trim().length > max) return mensaje;
  }
  for (const l of b.insumos) {
    if (!Number.isInteger(l.cantidad) || l.cantidad < 1) return `La cantidad de ${l.codigo} debe ser un número entero mayor que 0.`;
  }
  if (paraEmitir && !b.activos.length && !b.insumos.length) {
    return devolucion ? 'Agrega al menos un activo para emitir el acta.' : 'Agrega al menos un activo o insumo para emitir el acta.';
  }
  return null;
}

const nulo = (texto: string): string | null => texto.trim() || null;

/** Body of `POST /actas` and `PATCH /actas/{id}` (the items replace every line) */
export function payloadActa(b: BorradorActa): ActaDatos {
  const devolucion = b.tipo === 'devolucion';
  const items: ItemActaDatos[] = [
    ...b.activos.map((a): ItemActaDatos =>
      devolucion && a.estado_destino ? { activo_id: a.id, cantidad: 1, estado_destino: a.estado_destino } : { activo_id: a.id, cantidad: 1 }),
    ...b.insumos.map((i) => ({ insumo_id: i.id, cantidad: i.cantidad })),
  ];
  return {
    area_id: b.area_id!,
    receptor_nombre: b.receptor_nombre.trim(),
    receptor_ci: nulo(b.receptor_ci),
    receptor_cargo: nulo(b.receptor_cargo),
    ubicacion_destino: nulo(b.ubicacion_destino),
    observaciones: nulo(b.observaciones),
    items,
  };
}

/** Body of `POST /actas`: the tipo is only sent on create (PATCH refuses it) */
export function payloadNuevaActa(b: BorradorActa): ActaDatos {
  return { tipo: b.tipo, ...payloadActa(b) };
}

/** Lower case without accents, for client-side search */
function plano(texto: string): string {
  return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** Options whose fields contain every word of `texto` (none when it is blank), up to `limite` */
export function buscarOpciones<T>(opciones: readonly T[], texto: string, campos: (o: T) => (string | null)[], limite: number): T[] {
  const palabras = plano(texto).split(/\s+/).filter(Boolean);
  if (!palabras.length) return [];
  return opciones
    .filter((o) => {
      const buscable = plano(campos(o).filter(Boolean).join(' '));
      return palabras.every((p) => buscable.includes(p));
    })
    .slice(0, limite);
}

/** Warning under an insumo line whose amount is above the stock */
export function avisoStock(l: LineaInsumo): string | null {
  if (l.cantidad <= l.stock) return null;
  const quedan = Math.max(l.stock, 0);
  return `Solo ${quedan === 1 ? 'queda' : 'quedan'} ${cantidadConUnidad(quedan, l.unidad)}: no se podrá emitir hasta reponer.`;
}

/** Why an asset cannot be added to the borrador `actaId` (null = it can) */
export function motivoNoDisponible(o: OpcionActivoActa, actaId: number | null): string | null {
  if (o.estado === 'baja') return 'Está de baja';
  if (o.acta_borrador_id !== null && o.acta_borrador_id !== actaId) return `Ya está en el borrador #${o.acta_borrador_id}`;
  return null;
}

export type AccionActa = 'pdf' | 'editar' | 'emitir' | 'eliminar' | 'firma' | 'anular';

/** Actions of the detail by estado: annulling needs the Jefe role, whatever the module level */
export function accionesActa(estado: EstadoActa, puedeEditar: boolean, esJefe: boolean): AccionActa[] {
  if (estado === 'borrador') return puedeEditar ? ['pdf', 'editar', 'emitir', 'eliminar'] : ['pdf'];
  if (estado === 'emitida') {
    const acciones: AccionActa[] = ['pdf'];
    if (puedeEditar) acciones.push('firma');
    if (esJefe) acciones.push('anular');
    return acciones;
  }
  return ['pdf'];
}

export function nombrePdf(a: Pick<Acta, 'id' | 'numero'>): string {
  return a.numero ? `${a.numero}.pdf` : `borrador-acta-${a.id}.pdf`;
}

export function validarMotivo(motivo: string): string | null {
  const texto = motivo.trim();
  if (texto.length < 3) return 'Escribe el motivo de la anulación (al menos 3 caracteres).';
  if (texto.length > 300) return 'El motivo admite hasta 300 caracteres.';
  return null;
}

// --- signature pad ---------------------------------------------------------------------------

export interface Punto {
  x: number;
  y: number;
}

export type Trazo = Punto[];

export function firmaVacia(trazos: readonly Trazo[]): boolean {
  return !trazos.some((t) => t.length > 0);
}

/** Box around every stroke plus `margen` (clamped at 0), to crop the exported image */
export function limitesTrazos(
  trazos: readonly Trazo[], margen: number,
): { x: number; y: number; ancho: number; alto: number } | null {
  const puntos = trazos.flat();
  if (!puntos.length) return null;
  const xs = puntos.map((p) => p.x);
  const ys = puntos.map((p) => p.y);
  const x = Math.max(0, Math.min(...xs) - margen);
  const y = Math.max(0, Math.min(...ys) - margen);
  return { x, y, ancho: Math.max(...xs) + margen - x, alto: Math.max(...ys) + margen - y };
}
