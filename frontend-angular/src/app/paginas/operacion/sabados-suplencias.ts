import type { SabadosMes } from '../../core/modelos';

/**
 * Approved suplencias of the Saturday planner by cell (`fecha|titular perfil id`),
 * as "<suplente> cubre a <titular>" labels for the titular's cell of that date.
 */
export function suplenciasPorCelda(plan: SabadosMes | null): Record<string, string[]> {
  const celdas: Record<string, string[]> = {};
  for (const s of plan?.sabados ?? []) {
    for (const t of s.turnos) {
      for (const sup of t.suplencias ?? []) {
        const clave = `${s.fecha}|${sup.titular.id}`;
        (celdas[clave] ??= []).push(`${sup.suplente.nombre_completo} cubre a ${sup.titular.nombre_completo}`);
      }
    }
  }
  return celdas;
}
