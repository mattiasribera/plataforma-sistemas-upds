/** Pure helpers of the animated figures (`appCifra`, DESIGN.md §4 "Motion") */

/** Length of the count from the previous figure to the new one (styles.css `--mov-cifra`) */
export const DURACION_CIFRA_MS = 400;

const NUMERICO = /^-?\d+(\.\d+)?$/;

/** The number behind a figure: numbers and numeric strings; anything else ("—", words) is null */
export function leerCifra(valor: string | number | null | undefined): number | null {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : null;
  if (typeof valor === 'string' && NUMERICO.test(valor.trim())) return Number(valor.trim());
  return null;
}

/** Decimals the figure is shown with (those of the target, at most 2) */
export function decimalesDe(valor: string | number): number {
  const texto = typeof valor === 'number' ? String(valor) : valor.trim();
  const punto = texto.indexOf('.');
  return punto < 0 ? 0 : Math.min(2, texto.length - punto - 1);
}

/** Cubic ease-out over 0..1 (clamped) */
export function curvaSalida(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return 1 - (1 - x) ** 3;
}

/** The figure at progress `t` (0..1) of the count from `desde` to `hasta` */
export function cifraEn(desde: number, hasta: number, t: number, decimales: number): number {
  if (t >= 1) return hasta;
  const factor = 10 ** decimales;
  return Math.round((desde + (hasta - desde) * curvaSalida(t)) * factor) / factor;
}

export function textoCifra(valor: number, decimales: number): string {
  return valor.toFixed(decimales);
}

/** Counts only when a number really changed (first render and polling with the same value stay still) */
export function debeAnimarCifra(anterior: number | null, nuevo: number | null, reducirMovimiento: boolean): boolean {
  return !reducirMovimiento && anterior !== null && nuevo !== null && anterior !== nuevo;
}
