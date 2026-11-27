/**
 * Pure rules of the "new version" prompt (service worker updates).
 * The service in `actualizacion.service.ts` wires them to `SwUpdate`.
 */

/** Minimum wait between two update checks triggered by the tab becoming visible */
export const ESPERA_REVISION_MS = 15 * 60 * 1000;

/** True for the event that means a new version is downloaded and can be activated */
export function esVersionLista(evento: { type: string }): boolean {
  return evento.type === 'VERSION_READY';
}

/** Check for a new version when the tab is visible and the last check is old enough (or never ran) */
export function debeBuscarVersion(ultimaMs: number | null, ahoraMs: number, visible: boolean): boolean {
  if (!visible) return false;
  return ultimaMs === null || ahoraMs - ultimaMs >= ESPERA_REVISION_MS;
}
