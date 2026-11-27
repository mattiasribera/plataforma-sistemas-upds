/**
 * Suggested guides (`GET /asignacion/guias/sugeridas`, B3): the API ranks the active guides
 * by shared fallas, then categoría (lab tipo or Soporte categoría), then text.
 */

export interface CriterioSugeridas {
  /** fallas_pc ids marked on the ticket */
  fallas?: readonly number[];
  /** Lab ticket tipo */
  categoria?: string | null;
  /** Soporte ticket categoría */
  categoriaSoporte?: string | null;
  q?: string | null;
}

/** Query params for the endpoint, or null when there is nothing to ask */
export function parametrosSugeridas(c: CriterioSugeridas): Record<string, string> | null {
  const params: Record<string, string> = {};
  const fallas = [...new Set(c.fallas ?? [])].sort((a, b) => a - b);
  if (fallas.length) params['fallas'] = fallas.join(',');
  if (c.categoria) params['categoria'] = c.categoria;
  if (c.categoriaSoporte?.trim()) params['categoria_soporte'] = c.categoriaSoporte.trim();
  if (c.q?.trim()) params['q'] = c.q.trim();
  return Object.keys(params).length ? params : null;
}

/** `lista` with `id` added or removed */
export function alternarId<T>(lista: readonly T[], id: T): T[] {
  return lista.includes(id) ? lista.filter((x) => x !== id) : [...lista, id];
}
