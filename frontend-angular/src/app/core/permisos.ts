/**
 * Per-screen permissions (backend `horarios.modulos` / `permisos_rol` / `permisos_usuario`).
 * `GET /asignacion/me` returns the session's effective level per module (role default or
 * per-user override, capped); a module missing from the map counts as `sin_acceso`.
 */

export type NivelPermiso = 'sin_acceso' | 'ver' | 'editar';

export type ModuloPermiso =
  | 'horario_academico'
  | 'mi_turno'
  | 'cierre_turno'
  | 'atenciones_labs'
  | 'objetos_perdidos'
  | 'guias'
  | 'tablero'
  | 'laboratorios'
  | 'software'
  | 'equipo'
  | 'desempeno'
  | 'catalogos'
  | 'soporte_atenciones'
  | 'soporte_gestion'
  | 'auditoria'
  | 'sugerencias'
  | 'usuarios'
  | 'vencimientos'
  | 'inventario'
  | 'actas';

/** Effective level per module */
export type MapaPermisos = Partial<Record<ModuloPermiso, NivelPermiso>>;

export const NIVELES: readonly NivelPermiso[] = ['sin_acceso', 'ver', 'editar'];

/** Order of a level (sin_acceso < ver < editar); unknown values count as sin_acceso */
export function rangoNivel(nivel: string | null | undefined): number {
  return Math.max(0, NIVELES.indexOf(nivel as NivelPermiso));
}

/** Level of `modulo` in `mapa` (fail closed) */
export function nivelEn(mapa: MapaPermisos | null | undefined, modulo: ModuloPermiso): NivelPermiso {
  const nivel = mapa?.[modulo];
  return nivel && NIVELES.includes(nivel) ? nivel : 'sin_acceso';
}

/** Whether `mapa` grants at least `minimo` on `modulo` */
export function alcanza(mapa: MapaPermisos | null | undefined, modulo: ModuloPermiso, minimo: NivelPermiso = 'ver'): boolean {
  return rangoNivel(nivelEn(mapa, modulo)) >= rangoNivel(minimo);
}

/** Keeps only the known modules with a valid level (the API answer is untrusted input) */
export function normalizarPermisos(entrada: unknown): MapaPermisos {
  const mapa: MapaPermisos = {};
  if (!entrada || typeof entrada !== 'object') return mapa;
  for (const [modulo, nivel] of Object.entries(entrada as Record<string, unknown>)) {
    if (typeof nivel === 'string' && NIVELES.includes(nivel as NivelPermiso)) mapa[modulo as ModuloPermiso] = nivel as NivelPermiso;
  }
  return mapa;
}

/**
 * Weekly lab report (`/asignacion/reportes/semanal`): same guard as the API, `horario_academico`
 * `editar` or the Jefe role.
 */
export function puedeReporteSemanal(mapa: MapaPermisos | null | undefined, esJefe: boolean): boolean {
  return esJefe || alcanza(mapa, 'horario_academico', 'editar');
}

/**
 * Whether the session reaches the users page, the twin of the API scopes
 * (`services/politica_usuarios.py`): usuarios ver/editar, equipo editar (the Encargado's
 * default or an override), or the Encargado/Auxiliar role (team list, read-only).
 */
export function accesoUsuarios(role: string | null | undefined, mapa: MapaPermisos | null | undefined): boolean {
  return alcanza(mapa, 'usuarios') || alcanza(mapa, 'equipo', 'editar') || role === 'Encargado' || role === 'Auxiliar';
}
