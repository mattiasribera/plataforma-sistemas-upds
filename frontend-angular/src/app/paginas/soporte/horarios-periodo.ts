import { Periodo } from '../../core/horarios-tecnicos.service';

/**
 * Module the page starts on: the one in the URL (`?periodo=`), else the one in
 * force today, else the latest one. Null when there are no modules.
 */
export function periodoInicial(periodos: readonly Periodo[], idUrl: number | null): Periodo | null {
  return periodos.find((p) => p.id === idUrl) ?? periodos.find((p) => p.vigente) ?? periodos.at(-1) ?? null;
}

/** Module `delta` positions away in the ordered list; null past either end */
export function periodoVecino(periodos: readonly Periodo[], id: number, delta: number): Periodo | null {
  const i = periodos.findIndex((p) => p.id === id);
  return i < 0 ? null : (periodos[i + delta] ?? null);
}

/** `2026-10-29` -> `29/10` */
function ddmm(iso: string): string {
  const [, mes, dia] = iso.split('-');
  return `${dia}/${mes}`;
}

/** e.g. `Módulo 11 · 29/10 – 26/11` */
export function etiquetaPeriodo(p: Periodo): string {
  return `${p.nombre} · ${ddmm(p.fecha_inicio)} – ${ddmm(p.fecha_fin)}`;
}
