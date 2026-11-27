import { normalizar } from '../compartido/buscador.component';
import type { Software } from './modelos';
import type { DetallesTicket } from './tickets';

/**
 * Catalogue programs on lab tickets (B4, pure helpers). A `programas` ticket, or a docente
 * ticket whose pedido is `instalar_programa`, stores `detalles.software_ids` (ids of
 * `horarios.software`; the API refuses unknown, inactive, repeated or more than 20). The old
 * free text `detalles.programas` is only read, never written.
 */

export const MAX_PROGRAMAS = 20;
export const PEDIDO_INSTALAR = 'instalar_programa';

/** Active programs matching `texto` (no accents, any case), by name; `seleccion` stays even if inactive */
export function filtrarCatalogo(catalogo: readonly Software[], texto: string, seleccion: readonly number[] = []): Software[] {
  const palabras = normalizar(texto.trim()).split(/\s+/).filter(Boolean);
  return catalogo
    .filter((s) => s.activo || seleccion.includes(s.id))
    .filter((s) => palabras.every((p) => normalizar(s.nombre).includes(p)))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}

/** Names of the selected ids in their order; an id missing from the catalogue shows as `#id` */
export function nombresProgramas(ids: readonly number[], catalogo: readonly Software[]): string[] {
  const porId = new Map(catalogo.map((s) => [s.id, s.nombre]));
  return ids.map((id) => porId.get(id) ?? `#${id}`);
}

/** Catalogue programs whose name appears in a text (ticket templates), in catalogue order */
export function idsEnTexto(texto: string, catalogo: readonly Software[]): number[] {
  const plano = normalizar(texto);
  return catalogo.filter((s) => s.activo && plano.includes(normalizar(s.nombre))).map((s) => s.id);
}

/** "Instalar: SPSS, Docker" (the legacy free text when nothing was picked) */
export function descripcionProgramas(accion: string, ids: readonly number[], catalogo: readonly Software[], legado = ''): string {
  const programas = ids.length ? nombresProgramas(ids, catalogo).join(', ') : legado.trim();
  return `${accion}: ${programas}`.slice(0, 500);
}

/** Spanish warning for the selection, or null; `requerido` on programas tickets */
export function validarProgramas(ids: readonly number[], requerido: boolean): string | null {
  if (requerido && !ids.length) return 'Elige al menos un programa del catálogo.';
  if (ids.length > MAX_PROGRAMAS) return `Puedes elegir hasta ${MAX_PROGRAMAS} programas.`;
  return null;
}

/** Whether a ticket of this tipo and pedido names catalogue programs */
export function llevaProgramas(tipo: string | null | undefined, det: DetallesTicket): boolean {
  return tipo === 'programas' || (tipo === 'docente' && det.pedido === PEDIDO_INSTALAR);
}

/** Detalles to send: software_ids only where they belong (and not empty), accion only on programas */
export function detallesConProgramas(tipo: string | null | undefined, det: DetallesTicket): DetallesTicket {
  const limpio: DetallesTicket = { ...det };
  if (!llevaProgramas(tipo, det) || !det.software_ids?.length) delete limpio.software_ids;
  if (tipo !== 'programas') delete limpio.accion;
  return limpio;
}
