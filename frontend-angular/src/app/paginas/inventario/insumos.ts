import type { EstiloEstado } from '../../compartido/estado-chip.component';
import type {
  Insumo, InsumoDatos, MovimientoDatos, MovimientoInsumo, TipoInsumo, TipoMovimiento, UnidadInsumo,
} from '../../core/insumos.service';

/**
 * Insumos (consumables and spare parts): pure helpers (no Angular) shared by the catalogue, the
 * quick movements, the history and the Soporte resolve picker. Values mirror the API
 * (`horarios.insumos` / `insumos_movimientos`, migration 0051).
 */

export const TIPOS_INSUMO: readonly { valor: TipoInsumo; texto: string }[] = [
  { valor: 'toner', texto: 'Tóner / tinta' },
  { valor: 'cable', texto: 'Cable' },
  { valor: 'repuesto', texto: 'Repuesto' },
  { valor: 'periferico', texto: 'Periférico' },
  { valor: 'otro', texto: 'Otro' },
];

export const NOMBRE_TIPO_INSUMO = Object.fromEntries(TIPOS_INSUMO.map((t) => [t.valor, t.texto])) as Record<TipoInsumo, string>;

export const UNIDADES_INSUMO: readonly { valor: UnidadInsumo; texto: string }[] = [
  { valor: 'unidad', texto: 'Unidades' },
  { valor: 'metro', texto: 'Metros' },
  { valor: 'rollo', texto: 'Rollos' },
  { valor: 'caja', texto: 'Cajas' },
  { valor: 'paquete', texto: 'Paquetes' },
];

export const NOMBRE_MOVIMIENTO: Record<TipoMovimiento, string> = { entrada: 'Entrada', salida: 'Salida', ajuste: 'Ajuste' };

/** Same wording as the API (`fn_insumo_unidad`): "1 unidad", "2 unidades", "3 metros" */
export function cantidadConUnidad(cantidad: number, unidad: UnidadInsumo): string {
  if (Math.abs(cantidad) === 1) return `${cantidad} ${unidad}`;
  return `${cantidad} ${unidad === 'unidad' ? 'unidades' : `${unidad}s`}`;
}

/** Stock up to mínimo × this factor is "close to the mínimo" (aviso tone); DESIGN.md §9.2 */
export const UMBRAL_AVISO_STOCK = 1.25;

export type ClaveStock = 'inactivo' | 'bajo' | 'cerca' | 'sin' | 'ok';

/** Chip map of the stock column (`app-estado-chip [mapa]`, DESIGN.md §9.2) */
export const ESTILOS_STOCK: Record<ClaveStock, EstiloEstado> = {
  inactivo: { etiqueta: 'Inactivo', tono: 'neutro' },
  bajo: { etiqueta: 'Bajo mínimo', tono: 'error' },
  cerca: { etiqueta: 'Cerca del mínimo', tono: 'aviso' },
  sin: { etiqueta: 'Sin stock', tono: 'aviso' },
  ok: { etiqueta: 'Con stock', tono: 'exito' },
};

/**
 * State of the stock: inactive; below the mínimo; from the mínimo up to mínimo × 1.25; empty
 * without a mínimo; fine otherwise.
 */
export function claveStock(i: Pick<Insumo, 'stock' | 'stock_minimo' | 'activo'>): ClaveStock {
  if (!i.activo) return 'inactivo';
  if (i.stock_minimo > 0 && i.stock < i.stock_minimo) return 'bajo';
  if (i.stock_minimo > 0 && i.stock <= i.stock_minimo * UMBRAL_AVISO_STOCK) return 'cerca';
  if (i.stock <= 0) return 'sin';
  return 'ok';
}

export function estiloStock(i: Pick<Insumo, 'stock' | 'stock_minimo' | 'activo'>): EstiloEstado {
  return ESTILOS_STOCK[claveStock(i)];
}

/** Toast after a movement */
export const MOVIMIENTO_REGISTRADO: Record<TipoMovimiento, string> = {
  entrada: 'Entrada registrada', salida: 'Salida registrada', ajuste: 'Ajuste registrado',
};

export interface FiltroInsumos {
  texto: string;
  tipo: TipoInsumo | null;
  bajoMinimo: boolean;
  inactivos: boolean;
  pagina: number;
  porPagina: number;
}

/** Query of `GET /insumos`: only the active filters */
export function parametrosInsumos(f: FiltroInsumos): Record<string, string | number> {
  const params: Record<string, string | number> = {};
  if (f.texto.trim()) params['texto'] = f.texto.trim();
  if (f.tipo) params['tipo'] = f.tipo;
  if (f.bajoMinimo) params['bajo_minimo'] = 'true';
  if (f.inactivos) params['incluir_inactivos'] = 'true';
  params['pagina'] = f.pagina;
  params['por_pagina'] = f.porPagina;
  return params;
}

export interface FiltroMovimientos {
  tipo: TipoMovimiento | null;
  desde: string | null;
  hasta: string | null;
  areaId: number | null;
  activoId: number | null;
  atencionId: number | null;
  pagina: number;
  porPagina: number;
}

/** Query of the global ledger `GET /insumos/movimientos`: only the active filters */
export function parametrosMovimientos(f: FiltroMovimientos): Record<string, string | number> {
  const params: Record<string, string | number> = {};
  if (f.tipo) params['tipo'] = f.tipo;
  if (f.desde) params['desde'] = f.desde;
  if (f.hasta) params['hasta'] = f.hasta;
  if (f.areaId !== null) params['area_id'] = f.areaId;
  if (f.activoId !== null) params['activo_id'] = f.activoId;
  if (f.atencionId !== null) params['atencion_id'] = f.atencionId;
  params['pagina'] = f.pagina;
  params['por_pagina'] = f.porPagina;
  return params;
}

/** Form state: texts as typed ('' = empty) */
export interface BorradorInsumo {
  codigo: string;
  nombre: string;
  tipo: TipoInsumo;
  unidad: UnidadInsumo;
  stock_minimo: number | null;
  compatible_con: string;
  notas: string;
  activo: boolean;
}

export function borradorVacioInsumo(): BorradorInsumo {
  return { codigo: '', nombre: '', tipo: 'toner', unidad: 'unidad', stock_minimo: 0, compatible_con: '', notas: '', activo: true };
}

export function borradorDeInsumo(i: Insumo): BorradorInsumo {
  return {
    codigo: i.codigo, nombre: i.nombre, tipo: i.tipo, unidad: i.unidad, stock_minimo: i.stock_minimo,
    compatible_con: i.compatible_con ?? '', notas: i.notas ?? '', activo: i.activo,
  };
}

/** First problem of the form in Spanish, or null */
export function validarBorradorInsumo(b: BorradorInsumo): string | null {
  if (!b.codigo.trim()) return 'Escribe el código del insumo.';
  if (b.nombre.trim().length < 2) return 'El nombre debe tener al menos 2 caracteres.';
  if (b.stock_minimo === null || !Number.isInteger(b.stock_minimo) || b.stock_minimo < 0) return 'El mínimo debe ser un número entero de 0 o más.';
  return null;
}

const texto = (v: string): string | null => v.trim() || null;

export function datosInsumo(b: BorradorInsumo): InsumoDatos {
  return {
    codigo: b.codigo.trim(), nombre: b.nombre.trim(), tipo: b.tipo, unidad: b.unidad, stock_minimo: b.stock_minimo ?? 0,
    compatible_con: texto(b.compatible_con), notas: texto(b.notas), activo: b.activo,
  };
}

/** Only the fields that changed (PATCH) */
export function cambiosInsumo(original: Insumo, datos: InsumoDatos): Partial<InsumoDatos> {
  const cambios: Partial<Record<keyof InsumoDatos, unknown>> = {};
  for (const clave of Object.keys(datos) as (keyof InsumoDatos)[]) {
    if (datos[clave] !== original[clave]) cambios[clave] = datos[clave];
  }
  return cambios as Partial<InsumoDatos>;
}

/** Quick movement form state */
export interface BorradorMovimiento {
  tipo: TipoMovimiento;
  cantidad: number | null;
  area_id: number | null;
  activo_id: number | null;
  motivo: string;
  referencia: string;
}

export function borradorMovimiento(tipo: TipoMovimiento): BorradorMovimiento {
  return { tipo, cantidad: tipo === 'ajuste' ? null : 1, area_id: null, activo_id: null, motivo: '', referencia: '' };
}

/**
 * First problem of a movement in Spanish, or null. With the current stock a salida above it is
 * refused here too (the API answers 409 anyway); an ajuste is never limited by the stock.
 */
export function validarMovimiento(b: BorradorMovimiento, actual?: { stock: number; unidad: UnidadInsumo }): string | null {
  if (b.cantidad === null || (b.tipo !== 'ajuste' && b.cantidad <= 0)) return 'La cantidad debe ser mayor a 0.';
  if (!Number.isInteger(b.cantidad)) return 'La cantidad debe ser un número entero.';
  if (b.tipo === 'ajuste') {
    if (b.cantidad === 0) return 'El ajuste no puede ser 0.';
    if (!b.motivo.trim()) return 'Escribe el motivo del ajuste.';
  }
  if (b.tipo === 'salida' && actual && b.cantidad > actual.stock) {
    return `Stock insuficiente: quedan ${cantidadConUnidad(Math.max(actual.stock, 0), actual.unidad)}.`;
  }
  return null;
}

/** Body of `POST /insumos/{id}/movimientos`: only the filled optional fields */
export function payloadMovimiento(b: BorradorMovimiento): MovimientoDatos {
  const datos: MovimientoDatos = { tipo_movimiento: b.tipo, cantidad: b.cantidad ?? 0 };
  if (b.area_id !== null) datos.area_id = b.area_id;
  if (b.activo_id !== null) datos.activo_id = b.activo_id;
  if (b.motivo.trim()) datos.motivo = b.motivo.trim();
  if (b.referencia.trim()) datos.referencia = b.referencia.trim();
  return datos;
}

/** Stock after the movement being typed (the preview of the form) */
export function stockResultante(stock: number, b: BorradorMovimiento): number {
  if (b.cantidad === null || !Number.isFinite(b.cantidad)) return stock;
  return b.tipo === 'salida' ? stock - b.cantidad : stock + b.cantidad;
}

/** Title and detail of one history row */
export function textoMovimiento(m: MovimientoInsumo): { titulo: string; detalle: string | null } {
  const signo = m.delta > 0 ? '+' : '−';
  const titulo = `${NOMBRE_MOVIMIENTO[m.tipo_movimiento]} ${signo}${cantidadConUnidad(Math.abs(m.delta), m.unidad)}`;
  const partes = [
    m.area_nombre,
    m.activo_codigo ? `Activo ${m.activo_codigo}` : null,
    m.atencion_id !== null ? `Atención #${m.atencion_id}` : m.motivo,
    m.referencia ? `Ref. ${m.referencia}` : null,
  ].filter((p): p is string => !!p);
  return { titulo, detalle: partes.length ? partes.join(' · ') : null };
}

/** One line of the "Insumos usados" picker of the Soporte resolve form */
export interface LineaInsumo {
  insumo_id: number | null;
  cantidad: number | null;
}

export const INSUMOS_POR_ATENCION_MAX = 10;

/** Lines with an insumo chosen, as the API expects them */
export function lineasInsumoResolver(lineas: readonly LineaInsumo[]): { insumo_id: number; cantidad: number }[] {
  return lineas
    .filter((l): l is { insumo_id: number; cantidad: number | null } => l.insumo_id !== null)
    .map((l) => ({ insumo_id: l.insumo_id, cantidad: l.cantidad ?? 0 }));
}

/** First problem of the picker lines in Spanish, or null (lines without an insumo are ignored) */
export function validarLineasInsumo(
  lineas: readonly LineaInsumo[],
  stock: ReadonlyMap<number, { stock: number; unidad: UnidadInsumo; nombre: string }>,
): string | null {
  const elegidas = lineasInsumoResolver(lineas);
  if (elegidas.length > INSUMOS_POR_ATENCION_MAX) return `Registra como máximo ${INSUMOS_POR_ATENCION_MAX} insumos por atención.`;
  if (elegidas.some((l) => !Number.isInteger(l.cantidad) || l.cantidad <= 0)) return 'Indica una cantidad mayor a 0 para cada insumo.';
  if (new Set(elegidas.map((l) => l.insumo_id)).size !== elegidas.length) return 'No repitas un insumo: suma las cantidades en una sola línea.';
  for (const l of elegidas) {
    const s = stock.get(l.insumo_id);
    if (s && l.cantidad > s.stock) return `Stock insuficiente de ${s.nombre}: quedan ${cantidadConUnidad(Math.max(s.stock, 0), s.unidad)}.`;
  }
  return null;
}
