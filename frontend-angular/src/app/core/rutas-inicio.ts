import type { AuthService } from './auth.service';

/** Soporte home and the lab day grid's own route (the grid also answers on `/` when `/` is not redirected) */
export const RUTA_INICIO_SOPORTE = '/soporte/inicio';
export const RUTA_GRILLA = '/dia';
/** Phone-first home of the people on turno (Auxiliar, Encargado) */
export const RUTA_MI_TURNO = '/mi-turno';
/** The Jefe's home: Centro de control (live labs, today's figures, the team) */
export const RUTA_CENTRO = '/centro';

/**
 * Natural home of the session (where login and `/` land):
 * - Jefe (engineering head and infrastructure manager) → Centro de control;
 * - Técnico → Soporte home;
 * - Auxiliar and Encargado → "Mi turno" (the day grid stays in the menu on `/dia`);
 * - everyone else (Decano) → `/`, the lab day grid.
 */
export function rutaInicio(auth: AuthService): string {
  if (auth.esAdmin()) return RUTA_CENTRO;
  if (auth.esTecnico()) return RUTA_INICIO_SOPORTE;
  if (auth.esAuxiliar() || auth.esEncargado()) return RUTA_MI_TURNO;
  return '/';
}
