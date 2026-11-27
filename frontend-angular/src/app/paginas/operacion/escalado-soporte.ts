import type { Atencion } from '../../core/modelos';

/**
 * Pure rules of the lab → Soporte bridge (feature soporte-pendientes, T5). A lab ticket
 * escalated to Soporte becomes a pending Soporte ticket; while that one is pending the lab
 * ticket only closes from the Soporte "Pendientes" inbox (the database refuses otherwise).
 */

type Ticket = Pick<Atencion, 'estado' | 'tipo' | 'soporte_id' | 'soporte_estado'>;

/** Why "Marcar resuelto" is disabled on an escalated ticket (same text as the database error) */
export const MOTIVO_BLOQUEO_ESCALADA = 'Escalado a Soporte: se cierra desde Pendientes de Soporte.';

/** Linked to a Soporte ticket that is still open */
export function escaladaPendiente(t: Ticket): boolean {
  return t.soporte_id != null && t.soporte_estado === 'pendiente';
}

/**
 * "Escalar a Soporte": one open ticket (not a multi-PC batch, not an automatic state change)
 * that was never escalated, for someone who attends lab tickets.
 */
export function puedeEscalar(tickets: readonly Ticket[], atiende: boolean): boolean {
  if (!atiende || tickets.length !== 1) return false;
  const [t] = tickets;
  return t.estado !== 'resuelto' && t.tipo !== 'cambio_estado' && t.soporte_id == null;
}

/** One "Devolver al lab" from Soporte, stored in the lab ticket's `detalles.devoluciones` */
export interface Devolucion {
  motivo: string;
  por: string;
  por_id: number;
  /** ISO timestamp */
  en: string;
}

function esDevolucion(x: unknown): x is Devolucion {
  if (typeof x !== 'object' || x === null) return false;
  const d = x as Record<string, unknown>;
  return typeof d['motivo'] === 'string' && typeof d['en'] === 'string';
}

/** Devolution history of a lab ticket, oldest first (malformed entries are skipped) */
export function devoluciones(detalles: Record<string, unknown> | null | undefined): Devolucion[] {
  const lista = detalles?.['devoluciones'];
  return Array.isArray(lista) ? lista.filter(esDevolucion) : [];
}

/** Chip text: "Devuelto por Soporte", with the count when it came back more than once */
export function textoDevolucion(lista: readonly Devolucion[]): string {
  if (!lista.length) return '';
  return lista.length > 1 ? `Devuelto por Soporte · ${lista.length} veces` : 'Devuelto por Soporte';
}
