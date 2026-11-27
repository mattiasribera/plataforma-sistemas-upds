/**
 * Quick actions of the fichas a QR opens on the phone (feature qr-acciones-movil): the big buttons
 * on top of the lab PC ficha and the office asset ficha. Pure rules, so the visibility per
 * permission is tested without the components.
 */

export type AccionFichaPc = 'reportar' | 'historial';
export type AccionFichaActivo = 'soporte' | 'linea';

const PC_COMPLETA: readonly AccionFichaPc[] = ['reportar', 'historial'];
const PC_LECTURA: readonly AccionFichaPc[] = ['historial'];
const ACTIVO_SOPORTE: readonly AccionFichaActivo[] = ['soporte', 'linea'];
const ACTIVO_LECTURA: readonly AccionFichaActivo[] = ['linea'];

/**
 * Lab PC: "Reportar falla" opens the lab ticket form, which only opens for operators with
 * `atenciones_labs` editar (Auxiliar, Encargado and Técnico per their level); the rest only see
 * the history / network jump.
 */
export function accionesFichaPc(puedeOperar: boolean, editaAtencionesLabs: boolean): readonly AccionFichaPc[] {
  return puedeOperar && editaAtencionesLabs ? PC_COMPLETA : PC_LECTURA;
}

/** Office asset: "Registrar atención de Soporte" needs `soporte_atenciones` editar */
export function accionesFichaActivo(editaSoporte: boolean): readonly AccionFichaActivo[] {
  return editaSoporte ? ACTIVO_SOPORTE : ACTIVO_LECTURA;
}

/** Query of `/soporte/atenciones/nueva` that preselects the asset and its área */
export function consultaNuevaAtencion(a: { id: number; area_id: number }): { activo_id: number; area_id: number } {
  return { activo_id: a.id, area_id: a.area_id };
}
