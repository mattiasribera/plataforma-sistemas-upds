import { Router, UrlTree } from '@angular/router';

/**
 * `?returnUrl=` of the login: the page the user wanted (e.g. a QR scanned with the phone camera
 * while logged out, or a page whose token expired). Only an internal relative path is accepted,
 * never another site (open redirect). The legacy `?volver=` is still read for old links.
 */
export const PARAM_DESTINO = 'returnUrl';
const PARAM_LEGADO = 'volver';
export const LARGO_MAXIMO_DESTINO = 512;

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

function interna(ruta: string): boolean {
  return (
    ruta.length <= LARGO_MAXIMO_DESTINO &&
    ruta.startsWith('/') &&
    !ruta.startsWith('//') &&
    !ruta.includes('\\') &&
    !CONTROL.test(ruta) &&
    ruta !== '/' &&
    !ruta.startsWith('/login')
  );
}

/**
 * The internal path to go back to, or null. The value is checked as received and once decoded
 * (so `%2F%2Fevil.com` or `/%5Cevil.com` are refused too); a malformed encoding is refused.
 */
export function destinoSeguro(valor: string | null | undefined): string | null {
  if (!valor || valor.length > LARGO_MAXIMO_DESTINO) return null;
  let decodificado: string;
  try {
    decodificado = decodeURIComponent(valor);
  } catch {
    return null;
  }
  if (!interna(decodificado)) return null;
  if (valor.startsWith('/')) return interna(valor) ? valor : null;
  return decodificado;
}

/** `returnUrl` first, then the legacy `volver` */
export function destinoDeParametros(params: { get(clave: string): string | null }): string | null {
  return destinoSeguro(params.get(PARAM_DESTINO) ?? params.get(PARAM_LEGADO));
}

/** Login URL that comes back to `url` after signing in */
export function urlLogin(router: Router, url: string): UrlTree {
  const destino = destinoSeguro(url);
  return router.createUrlTree(['/login'], destino ? { queryParams: { [PARAM_DESTINO]: destino } } : {});
}
