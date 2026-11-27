/** Pure rule of the one-off live-data signals (`appSenal`, DESIGN.md §4 "Motion") */

export type ModoSenal = 'sube' | 'empeora';
type ValorSenal = string | number | null | undefined;

/** Severity of a lab semáforo: only getting worse is signalled */
const GRAVEDAD: Record<string, number> = { verde: 0, amarillo: 1, rojo: 2 };

/**
 * Whether a change deserves a one-off signal: never for the first known value (null/undefined
 * before means "not loaded yet"), `sube` when a count increases, `empeora` when a semáforo gets worse.
 */
export function debeSenalar(anterior: ValorSenal, nuevo: ValorSenal, modo: ModoSenal): boolean {
  if (anterior === null || anterior === undefined || nuevo === null || nuevo === undefined) return false;
  if (modo === 'sube') return Number(nuevo) > Number(anterior);
  return (GRAVEDAD[String(nuevo)] ?? 0) > (GRAVEDAD[String(anterior)] ?? 0);
}
