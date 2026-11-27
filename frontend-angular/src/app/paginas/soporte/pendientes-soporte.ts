import type { AccionFila } from '../../compartido/acciones-fila';
import type { EstiloEstado } from '../../compartido/estado-chip.component';
import { deIso } from '../../core/fechas';
import type { AtencionSoporte, EstadoAtencionSoporte, MotivoPendiente } from '../../core/soporte.service';

/**
 * Pure rules of pending Soporte tickets (feature soporte-pendientes): the adaptive submit of
 * "Nueva atención" and the rows of the Pendientes inbox. Priority scale 1 = Alta (most
 * urgent, sorted first), 2 = Media (default), 3 = Baja — the same scale as the lab tickets.
 */

export const PRIORIDADES_SOPORTE: readonly { valor: number; texto: string }[] = [
  { valor: 1, texto: 'Alta' },
  { valor: 2, texto: 'Media' },
  { valor: 3, texto: 'Baja' },
];

/** Priority chips for `app-estado-chip` (`[estado]="'' + prioridad" [mapa]="mapaPrioridad"`) */
export const MAPA_PRIORIDAD: Record<string, EstiloEstado> = {
  '1': { etiqueta: 'Alta', tono: 'error' },
  '2': { etiqueta: 'Media', tono: 'aviso' },
  '3': { etiqueta: 'Baja', tono: 'neutro' },
};

export const MOTIVOS_PENDIENTE: readonly { valor: MotivoPendiente; texto: string }[] = [
  { valor: 'repuesto', texto: 'Repuesto' },
  { valor: 'garantia', texto: 'Garantía' },
  { valor: 'visita', texto: 'Visita programada' },
  { valor: 'otro', texto: 'Otro' },
];

/** Label of a pending reason; '' when there is none */
export function textoMotivo(motivo: string | null | undefined): string {
  return MOTIVOS_PENDIENTE.find((m) => m.valor === motivo)?.texto ?? '';
}

/** The area's criticality when it is a valid priority, else Media */
export function prioridadPorDefecto(criticidad: number | null | undefined): number {
  return PRIORIDADES_SOPORTE.some((p) => p.valor === criticidad) ? (criticidad as number) : 2;
}

/**
 * Pending once something was described and the solution is still empty; an empty form stays
 * "solved" so it does not open on the pending controls.
 */
export function modoRegistro(descripcion: string, solucion: string): EstadoAtencionSoporte {
  return descripcion.trim() && !solucion.trim() ? 'pendiente' : 'resuelta';
}

/** Text of the single "Registrar" button */
export function textoRegistrar(cantidadLista: number, modo: EstadoAtencionSoporte): string {
  if (cantidadLista === 1) return 'Registrar 1 atención';
  if (cantidadLista > 1) return `Registrar las ${cantidadLista} atenciones`;
  return modo === 'pendiente' ? 'Registrar como pendiente' : 'Registrar la atención';
}

/** State fields of one batch row; a pending row carries no solution */
export function camposEstado(
  modo: EstadoAtencionSoporte,
  prioridad: number,
  motivo: MotivoPendiente | null,
): { estado: EstadoAtencionSoporte; prioridad: number | null; motivo_pendiente: MotivoPendiente | null; solucion?: null } {
  if (modo === 'resuelta') return { estado: 'resuelta', prioridad: null, motivo_pendiente: null };
  return { estado: 'pendiente', prioridad, motivo_pendiente: motivo, solucion: null };
}

const DIA_MS = 86_400_000;

/** Age of a pending ticket from its date (`YYYY-MM-DD`) to `hoy`: "Hoy", "Ayer", "Hace N días" */
export function edadPendiente(fecha: string, hoy: string): string {
  const dias = Math.max(0, Math.round((deIso(hoy).getTime() - deIso(fecha).getTime()) / DIA_MS));
  if (dias === 0) return 'Hoy';
  if (dias === 1) return 'Ayer';
  return `Hace ${dias} días`;
}

// --- Pending rows in the general Soporte table ------------------------------------------------

/** Chip text of a pending row ("Pendiente · Repuesto"); '' for a solved one */
export function etiquetaPendiente(a: Pick<AtencionSoporte, 'estado' | 'motivo_pendiente'>): string {
  if (a.estado !== 'pendiente') return '';
  const motivo = textoMotivo(a.motivo_pendiente);
  return motivo ? `Pendiente · ${motivo}` : 'Pendiente';
}

const VER: AccionFila = { clave: 'ver', texto: 'Ver', icono: 'ver' };
const RESOLVER_TABLA: AccionFila = { clave: 'resolver', texto: 'Resolver', icono: 'ok' };
const RECLASIFICAR: AccionFila = { clave: 'reclasificar', texto: 'Reclasificar área', icono: 'editar' };
const ACCIONES_RESUELTA: readonly AccionFila[] = [VER];
const ACCIONES_PENDIENTE: readonly AccionFila[] = [VER, RESOLVER_TABLA];
const ACCIONES_RESUELTA_GESTION: readonly AccionFila[] = [VER, RECLASIFICAR];
const ACCIONES_PENDIENTE_GESTION: readonly AccionFila[] = [VER, RESOLVER_TABLA, RECLASIFICAR];

/**
 * Row actions of the general table (constants: no new arrays per change detection).
 * `reclasificar` (soporte_gestion editar) adds "Reclasificar área".
 */
export function accionesTablaSoporte(a: Pick<AtencionSoporte, 'estado'>, reclasificar = false): readonly AccionFila[] {
  if (a.estado === 'pendiente') return reclasificar ? ACCIONES_PENDIENTE_GESTION : ACCIONES_PENDIENTE;
  return reclasificar ? ACCIONES_RESUELTA_GESTION : ACCIONES_RESUELTA;
}

/** The general edit form only opens for solved tickets: pending ones close with "Marcar como resuelta" in the ticket */
export function editableEnSoporte(a: Pick<AtencionSoporte, 'estado'>, esDuenoConPermiso: boolean): boolean {
  return esDuenoConPermiso && a.estado !== 'pendiente';
}

/** `?id=` of the Pendientes inbox: a positive integer, else null */
export function idResaltado(valor: string | null | undefined): number | null {
  if (!valor || !/^\d+$/.test(valor)) return null;
  const id = Number(valor);
  return id > 0 ? id : null;
}

// --- Tickets escalated from a lab (lab → Soporte bridge) -------------------------------------

/** Chip of a row that came from a lab ticket (`[estado]="'lab'" [mapa]="mapaOrigen"`) */
export const MAPA_ORIGEN: Record<string, EstiloEstado> = {
  lab: { etiqueta: 'Desde laboratorio', tono: 'progreso', icono: 'laboratorio' },
};

/** Same limit as the API (`DevolverIn.motivo`) */
export const MOTIVO_DEVOLUCION_MAX = 500;

export function motivoDevolucionValido(motivo: string): boolean {
  const limpio = motivo.trim();
  return limpio.length > 0 && limpio.length <= MOTIVO_DEVOLUCION_MAX;
}

const RESOLVER: AccionFila = { clave: 'resolver', texto: 'Resolver', icono: 'ok' };
const DEVOLVER: AccionFila = { clave: 'devolver', texto: 'Devolver al lab', icono: 'restaurar' };
const REASIGNAR: AccionFila = { clave: 'reasignar', texto: 'Reasignar', icono: 'usuarios' };
const ACCIONES_INBOX = new Map<string, readonly AccionFila[]>();

/**
 * Row actions of the Pendientes inbox: closing (assignee, creator or management), sending a
 * lab ticket back (whoever can close it) and reassigning (management). Cached constants.
 */
export function accionesPendiente(resolver: boolean, reasignar: boolean, desdeLab: boolean): readonly AccionFila[] {
  const clave = `${resolver}-${reasignar}-${desdeLab}`;
  let acciones = ACCIONES_INBOX.get(clave);
  if (!acciones) {
    acciones = [
      ...(resolver ? [RESOLVER] : []),
      ...(resolver && desdeLab ? [DEVOLVER] : []),
      ...(reasignar ? [REASIGNAR] : []),
    ];
    ACCIONES_INBOX.set(clave, acciones);
  }
  return acciones;
}
