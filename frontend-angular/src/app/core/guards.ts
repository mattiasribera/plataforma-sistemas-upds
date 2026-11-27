import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';
import { destinoDeParametros, urlLogin } from './volver';
import { rutaInicio } from './rutas-inicio';
import { accesoUsuarios, alcanza, ModuloPermiso, NivelPermiso } from './permisos';
import type { RolSoporte } from './modelos';

/** Exige sesión iniciada con perfil activo y con acceso (el Invitado va a la espera) */
export const exigirSesion: CanActivateFn = async (_ruta, estado) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.inicializar();
  if (!auth.perfil()?.activo) return urlLogin(router, estado.url);
  return auth.esInvitado() ? router.createUrlTree(['/espera']) : true;
};

/**
 * Pantalla de espera: solo para el Invitado (sin acceso todavía), con sesión (Google) o sin ella
 * (cuenta solicitada desde el login, que se sigue por su correo)
 */
export const exigirInvitado: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.inicializar();
  if (!auth.perfil() && auth.solicitudEnEspera()) return true;
  if (!auth.perfil()?.activo) return router.createUrlTree(['/login']);
  return auth.esInvitado() ? true : router.createUrlTree(['/']);
};

/** Whether the session reaches any of the `[modulo, nivel]` pairs */
function alcanzaAlguno(auth: AuthService, requisitos: readonly (readonly [ModuloPermiso, NivelPermiso])[]): boolean {
  const mapa = auth.perfil()?.permisos;
  return requisitos.some(([modulo, nivel]) => alcanza(mapa, modulo, nivel));
}

/** Where a denied session goes: its home, or the profile when the home itself is the denied page (no loop) */
function destinoDenegado(auth: AuthService, router: Router, url: string) {
  const inicio = rutaInicio(auth);
  const pedido = url.split(/[?#]/)[0];
  return router.createUrlTree([pedido === inicio ? '/cuenta/perfil' : inicio]);
}

/**
 * Screen guard by permission module: without the level the session goes to its home
 * (`rutaInicio`), or to the profile when the home itself is the denied page (no loop).
 * Extra `[modulo, nivel]` pairs are alternatives (any of them grants the screen).
 */
export function exigirModulo(
  modulo: ModuloPermiso,
  nivel: NivelPermiso = 'ver',
  ...alternativas: (readonly [ModuloPermiso, NivelPermiso])[]
): CanActivateFn {
  return async (_ruta, estado) => {
    const auth = inject(AuthService);
    const router = inject(Router);
    await auth.inicializar();
    if (alcanzaAlguno(auth, [[modulo, nivel], ...alternativas])) return true;
    return destinoDenegado(auth, router, estado.url);
  };
}

/**
 * Role focus on a route, the guard twin of the sidebar's `fuera`: `roles` are sent away
 * (same destination as `exigirModulo`) unless a per-user exception grants one of
 * `excepcionPor`, which also brings the entry back to their sidebar. Pages without a
 * module (own account pages) pass none, so no exception re-opens them.
 * Compose it with `exigirModulo`, which still checks the level.
 */
export function negarARoles(roles: readonly RolSoporte[], excepcionPor: readonly ModuloPermiso[] = []): CanActivateFn {
  return async (_ruta, estado) => {
    const auth = inject(AuthService);
    const router = inject(Router);
    await auth.inicializar();
    if (!roles.includes(auth.role())) return true;
    const excepciones = auth.perfil()?.excepciones ?? [];
    if (excepcionPor.some((m) => excepciones.includes(m))) return true;
    return destinoDenegado(auth, router, estado.url);
  };
}

/** Users page (`/usuarios`): Jefe, Encargado and Auxiliar, scoped by the API (`accesoUsuarios`) */
export const exigirUsuarios: CanActivateFn = async (_ruta, estado) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.inicializar();
  if (accesoUsuarios(auth.role(), auth.perfil()?.permisos)) return true;
  return destinoDenegado(auth, router, estado.url);
};

/**
 * Solo Jefe (administrador): his landing, the Centro de control (not a permission module).
 * A developer passes too (`actuaComoJefe`), except in QA mode.
 */
export const exigirAdmin: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.inicializar();
  return auth.actuaComoJefe() ? true : router.createUrlTree(['/']);
};

/**
 * `/` is each role's landing: Técnico and Jefe go to the Soporte home,
 * Auxiliar and Encargado to "Mi turno", everyone else stays on the lab day grid (also on `/dia`).
 */
export const aterrizarPorRol: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.inicializar();
  const destino = rutaInicio(auth);
  return destino === '/' ? true : router.createUrlTree([destino]);
};

/** Si ya hay sesión, el login redirige al inicio (o a la página pedida en `?returnUrl=`) */
export const soloSinSesion: CanActivateFn = async (ruta) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.inicializar();
  if (!auth.perfil()?.activo) return true;
  const volver = auth.esInvitado() ? null : destinoDeParametros(ruta.queryParamMap);
  return router.parseUrl(volver ?? '/');
};
