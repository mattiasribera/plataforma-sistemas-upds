/** The part of an ActivatedRouteSnapshot this check reads */
export interface NodoRuta {
  readonly data: Record<string, unknown>;
  readonly firstChild: NodoRuta | null;
}

/**
 * Whether the layout must hold the page until the shared catalogs are loaded. Pages read the
 * catalogs synchronously, so by default they wait; a page whose route declares
 * `data: { sinCatalogos: true }` renders at once (the homes, so the first screen skips one round
 * trip). Only the active leaf decides: a marked parent does not free a child that is not marked.
 */
export function necesitaCatalogos(raiz: NodoRuta | null): boolean {
  if (!raiz) return true;
  let hoja = raiz;
  while (hoja.firstChild) hoja = hoja.firstChild;
  return hoja.data['sinCatalogos'] !== true;
}
