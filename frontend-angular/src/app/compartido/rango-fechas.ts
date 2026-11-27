import { sumarDias } from '../core/fechas';
import { ChipFiltro } from './barra-filtros';

/**
 * Pure helpers of the date-range filter (`app-filtro-fechas`, DESIGN.md §9.8):
 * compact labels and quick presets. Dates are ISO `YYYY-MM-DD` strings.
 */
export interface RangoFechas {
  desde: string | null;
  hasta: string | null;
}

export type PresetRango = 'hoy' | 'semana' | 'mes';

export const PRESETS_RANGO: readonly { clave: PresetRango; texto: string }[] = [
  { clave: 'hoy', texto: 'Hoy' },
  { clave: 'semana', texto: 'Últimos 7 días' },
  { clave: 'mes', texto: 'Este mes' },
];

/** "2026-10-01" → "01/10" in the current year, "01/10/25" otherwise */
export function fechaCorta(iso: string, hoy: string): string {
  const [a, m, d] = iso.split('-');
  return a === hoy.slice(0, 4) ? `${d}/${m}` : `${d}/${m}/${a.slice(2)}`;
}

/** Compact text of a range: "Todas", "01/10 – 13/10", "Desde 01/10", "Hasta 13/10" or one day */
export function textoRango(r: RangoFechas, hoy: string): string {
  if (r.desde && r.hasta) {
    return r.desde === r.hasta ? fechaCorta(r.desde, hoy) : `${fechaCorta(r.desde, hoy)} – ${fechaCorta(r.hasta, hoy)}`;
  }
  if (r.desde) return `Desde ${fechaCorta(r.desde, hoy)}`;
  if (r.hasta) return `Hasta ${fechaCorta(r.hasta, hoy)}`;
  return 'Todas';
}

export function rangoActivo(r: RangoFechas): boolean {
  return !!(r.desde || r.hasta);
}

/** Range of a quick preset, ending today */
export function rangoPreset(preset: PresetRango, hoy: string): RangoFechas {
  if (preset === 'hoy') return { desde: hoy, hasta: hoy };
  if (preset === 'semana') return { desde: sumarDias(hoy, -6), hasta: hoy };
  return { desde: `${hoy.slice(0, 7)}-01`, hasta: hoy };
}

/** A start after the end is swapped so the range is always valid */
export function normalizarRango(r: RangoFechas): RangoFechas {
  return r.desde && r.hasta && r.desde > r.hasta ? { desde: r.hasta, hasta: r.desde } : r;
}

/** The removable chip of an active range for `app-barra-filtros` (`chipsExtra`) */
export function chipsRango(r: RangoFechas, hoy: string, clave = 'fecha', etiqueta = 'Fecha'): ChipFiltro[] {
  return rangoActivo(r) ? [{ clave, texto: `${etiqueta}: ${textoRango(r, hoy)}` }] : [];
}
