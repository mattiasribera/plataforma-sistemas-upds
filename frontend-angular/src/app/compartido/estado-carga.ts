/** What a data region shows. */
export type FaseCarga = 'cargando' | 'error' | 'vacio' | 'datos';

/**
 * The one rule for a data region (list, table, detail): loading -> error -> empty -> data.
 * - Nothing loaded yet and a load running: `cargando` (never the empty state).
 * - A failed load: `error` (never the empty state, which would read as "there is nothing").
 * - A background refresh while rows are on screen: `datos` (keep them, do not flash a loader).
 *
 * ```html
 * @switch (fase()) {
 *   @case ('cargando') { <app-esqueleto forma="filas" /> }
 *   @case ('error') { <app-estado-error [mensaje]="error()" (reintentar)="cargar()" /> }
 *   @case ('vacio') { <app-estado-vacio class="tarjeta" titulo="…" /> }
 *   @default { …rows… }
 * }
 * ```
 */
export function faseCarga(estado: { cargando: boolean; error: string | null | undefined; vacio: boolean }): FaseCarga {
  if (estado.cargando) return estado.vacio ? 'cargando' : 'datos';
  if (estado.error) return 'error';
  return estado.vacio ? 'vacio' : 'datos';
}
