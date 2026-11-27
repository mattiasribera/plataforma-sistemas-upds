/**
 * Pure rules of the autosaved checklist of Mi turno (feature checklist-autoguardado). Every tap
 * is sent to the server draft at once; a send that fails stays in a small local queue (item →
 * last change, `null` = un-answer) that is retried later and wins over the server copy when the
 * page reloads.
 */

export interface RespuestaBorrador {
  ok: boolean;
  nota: string | null;
}

/** Item id → answer */
export type Respuestas = Record<number, RespuestaBorrador>;

/** Item id → last change not yet confirmed by the server (`null`: un-answer) */
export type Cola = Record<number, RespuestaBorrador | null>;

export type EstadoItem = 'guardado' | 'pendiente' | 'sin-responder';

/** Retry gap while something is queued (no polling otherwise) */
export const REINTENTO_MS = 30_000;

const PREFIJO_COLA = 'upds.checklist.cola';

export function claveCola(fecha: string, turno: string, labId: number, tipo: string): string {
  return `${PREFIJO_COLA}.${fecha}.${turno}.${labId}.${tipo}`;
}

/** Answers of the server draft (`null`: no draft yet). Answers of deleted items are skipped */
export function respuestasDe(
  borrador: { respuestas: readonly { item_id: number | null; ok: boolean; nota: string | null }[] } | null,
): Respuestas {
  const out: Respuestas = {};
  for (const r of borrador?.respuestas ?? []) {
    if (r.item_id !== null) out[r.item_id] = { ok: r.ok, nota: r.nota };
  }
  return out;
}

/** Server answers with the queued local changes applied on top */
export function combinar(servidor: Respuestas, cola: Cola): Respuestas {
  const out: Respuestas = { ...servidor };
  for (const [id, cambio] of Object.entries(cola)) {
    if (cambio === null) delete out[Number(id)];
    else out[Number(id)] = cambio;
  }
  return out;
}

/** Queue with this item's latest change (replaces an older queued one) */
export function conCambio(cola: Cola, itemId: number, cambio: RespuestaBorrador | null): Cola {
  return { ...cola, [itemId]: cambio };
}

function igual(a: RespuestaBorrador | null | undefined, b: RespuestaBorrador | null): boolean {
  if (a === undefined) return false;
  if (a === null || b === null) return a === b;
  return a.ok === b.ok && a.nota === b.nota;
}

/** Drops the item from the queue only if the queued change is the one the server just stored */
export function quitarDeCola(cola: Cola, itemId: number, guardado: RespuestaBorrador | null): Cola {
  if (!igual(cola[itemId], guardado)) return cola;
  const { [itemId]: _, ...resto } = cola;
  return resto;
}

export function estadoItem(itemId: number, respuestas: Respuestas, cola: Cola): EstadoItem {
  if (itemId in cola) return 'pendiente';
  return respuestas[itemId] ? 'guardado' : 'sin-responder';
}

export function completo(items: readonly number[], respuestas: Respuestas): boolean {
  return items.length > 0 && items.every((id) => respuestas[id] !== undefined);
}

export function problemas(items: readonly number[], respuestas: Respuestas): number {
  return items.filter((id) => respuestas[id]?.ok === false).length;
}
