import type { EstiloEstado } from '../../compartido/estado-chip.component';

/**
 * Urgency of an expiry date (pure helpers, no Angular). The buckets match the API
 * (`horarios.fn_tramo_vencimiento`, migration 0043): expired, up to 7, 15 and 30 days, later.
 * Dates are ISO `yyyy-mm-dd` in La Paz (`fechaActual(environment.zonaHoraria)` for today).
 */

export type TramoVencimiento = 'vencido' | 'en_7' | 'en_15' | 'en_30' | 'mas_adelante';

/** Buckets in urgency order with their label and status tone (`app-estado-chip` map) */
export const TRAMOS: readonly { tramo: TramoVencimiento; estilo: EstiloEstado }[] = [
  { tramo: 'vencido', estilo: { etiqueta: 'Vencido', tono: 'error' } },
  { tramo: 'en_7', estilo: { etiqueta: 'En 7 días', tono: 'error', icono: 'alerta' } },
  { tramo: 'en_15', estilo: { etiqueta: 'En 15 días', tono: 'aviso' } },
  { tramo: 'en_30', estilo: { etiqueta: 'En 30 días', tono: 'info' } },
  { tramo: 'mas_adelante', estilo: { etiqueta: 'Más adelante', tono: 'exito' } },
];

/** Chip map for `app-estado-chip [mapa]` */
export const ESTILOS_TRAMO = Object.fromEntries(TRAMOS.map((t) => [t.tramo, t.estilo])) as Record<TramoVencimiento, EstiloEstado>;

const MS_DIA = 86_400_000;

function utc(iso: string): number {
  const [a, m, d] = iso.slice(0, 10).split('-').map(Number);
  return Date.UTC(a, m - 1, d);
}

/** Calendar days from `hoy` to `fecha` (0 = today, negative = already expired) */
export function diasRestantes(fecha: string, hoy: string): number {
  return Math.round((utc(fecha) - utc(hoy)) / MS_DIA);
}

export function tramoDe(dias: number): TramoVencimiento {
  if (dias < 0) return 'vencido';
  if (dias <= 7) return 'en_7';
  if (dias <= 15) return 'en_15';
  if (dias <= 30) return 'en_30';
  return 'mas_adelante';
}

/** "Faltan N días" / "Venció hace N días" */
export function textoDias(dias: number): string {
  if (dias === 0) return 'Vence hoy';
  if (dias === 1) return 'Vence mañana';
  if (dias > 1) return `Faltan ${dias} días`;
  if (dias === -1) return 'Venció ayer';
  return `Venció hace ${-dias} días`;
}

export interface GrupoTramo<T> {
  tramo: TramoVencimiento;
  etiqueta: string;
  items: T[];
}

/** Items per bucket in urgency order (empty buckets left out), each sorted by date */
export function agruparPorTramo<T extends { fecha_vencimiento: string }>(items: readonly T[], hoy: string): GrupoTramo<T>[] {
  const ordenados = [...items].sort((a, b) => a.fecha_vencimiento.localeCompare(b.fecha_vencimiento));
  return TRAMOS.map((t) => ({
    tramo: t.tramo,
    etiqueta: t.estilo.etiqueta,
    items: ordenados.filter((i) => tramoDe(diasRestantes(i.fecha_vencimiento, hoy)) === t.tramo),
  })).filter((g) => g.items.length > 0);
}
