import { normalizar } from '../../compartido/buscador.component';
import { deIso, fechaNumerica } from '../../core/fechas';
import type { AtencionSoporte } from '../../core/soporte.service';

/**
 * Pure rules of the "Tus atenciones parecidas" panel of Nueva atención: the technician's own
 * solved tickets of one category, grouped by identical text so one row can fill the
 * description and the solution again.
 */

/** One reusable text pair and how often the technician used it */
export interface Parecida {
  /** Normalized "descripción|solución": identifies the row */
  clave: string;
  descripcion: string;
  solucion: string;
  veces: number;
  /** ISO date (YYYY-MM-DD) of the newest use */
  ultima: string;
}

/** Same text ignoring case, accents and repeated spaces */
function claveTexto(texto: string): string {
  return normalizar(texto.trim().replace(/\s+/g, ' '));
}

/**
 * Solved rows with a solution, grouped by identical description and solution. The newest
 * wording of each group is kept. Most used first, then the most recent.
 */
export function agruparParecidas(
  atenciones: readonly Pick<AtencionSoporte, 'descripcion' | 'solucion' | 'estado' | 'fecha_registro'>[],
): Parecida[] {
  const grupos = new Map<string, Parecida>();
  for (const a of atenciones) {
    const descripcion = a.descripcion.trim();
    const solucion = (a.solucion ?? '').trim();
    if (a.estado !== 'resuelta' || !descripcion || !solucion) continue;
    const clave = `${claveTexto(descripcion)}|${claveTexto(solucion)}`;
    const actual = grupos.get(clave);
    if (!actual) {
      grupos.set(clave, { clave, descripcion, solucion, veces: 1, ultima: a.fecha_registro });
      continue;
    }
    actual.veces++;
    if (a.fecha_registro > actual.ultima) Object.assign(actual, { descripcion, solucion, ultima: a.fecha_registro });
  }
  return [...grupos.values()].sort((x, y) => y.veces - x.veces || y.ultima.localeCompare(x.ultima));
}

/** Rows whose description or solution contains the search text (accents ignored) */
export function filtrarParecidas(lista: readonly Parecida[], busqueda: string): readonly Parecida[] {
  const q = normalizar(busqueda.trim());
  if (!q) return lista;
  return lista.filter((p) => normalizar(`${p.descripcion} ${p.solucion}`).includes(q));
}

const DIA_MS = 86_400_000;

/** "Usada 3 veces · última ayer" */
export function textoUso(p: Pick<Parecida, 'veces' | 'ultima'>, hoy: string): string {
  const veces = p.veces === 1 ? 'Usada 1 vez' : `Usada ${p.veces} veces`;
  const dias = Math.round((deIso(hoy).getTime() - deIso(p.ultima).getTime()) / DIA_MS);
  const cuando = dias <= 0 ? 'hoy' : dias === 1 ? 'ayer' : dias < 7 ? `hace ${dias} días` : `el ${fechaNumerica(p.ultima)}`;
  return `${veces} · última ${cuando}`;
}
