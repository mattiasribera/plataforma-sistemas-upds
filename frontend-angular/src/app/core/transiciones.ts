import type { ViewTransitionInfo } from '@angular/router';

/** The part of an ActivatedRouteSnapshot the route key needs (root → leaf through firstChild) */
export interface NodoRuta {
  url: readonly { path: string }[];
  firstChild: NodoRuta | null;
}

/** Class on <html> while a route transition runs: only then does the content area get its view-transition-name */
export const CLASE_TRANSICION_RUTA = 'transicion-ruta';

/** Path of a route tree without query string or fragment ("/soporte/atenciones/12") */
export function rutaSinConsulta(raiz: NodoRuta): string {
  const segmentos: string[] = [];
  for (let nodo: NodoRuta | null = raiz; nodo; nodo = nodo.firstChild) {
    segmentos.push(...nodo.url.map((s) => s.path));
  }
  return '/' + segmentos.join('/');
}

/**
 * A navigation cross-fades the content only when it changes page: filters and `?lab=` only touch
 * the query string and must not flash the page, and reduced motion means no animation at all.
 */
export function debeAnimarNavegacion(desde: NodoRuta, hacia: NodoRuta, reducirMovimiento: boolean): boolean {
  return !reducirMovimiento && rutaSinConsulta(desde) !== rutaSinConsulta(hacia);
}

/** Whether the user asked the system for reduced motion (JS-driven motion checks it; CSS uses the media query) */
export function prefiereMenosMovimiento(): boolean {
  return typeof window !== 'undefined' && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
}

/** `withViewTransitions` hook: skips unwanted transitions and scopes the rest to the content area */
export function alCrearTransicionRuta({ transition, from, to }: ViewTransitionInfo): void {
  if (!debeAnimarNavegacion(from, to, prefiereMenosMovimiento())) {
    transition.skipTransition();
    return;
  }
  const html = document.documentElement;
  html.classList.add(CLASE_TRANSICION_RUTA);
  // `finished` also settles when the transition is skipped or aborted
  void transition.finished.finally(() => html.classList.remove(CLASE_TRANSICION_RUTA));
}
