import { aMinutos, hhmm } from '../../core/fechas';
import { Ocupacion } from '../../core/modelos';
import { BloqueLab } from '../../core/mi-turno.service';

/** Start and end of the turno shown on the clock ('HH:MM') */
export interface RangoTurno {
  inicio: string;
  fin: string;
}

/** Where the clock stands relative to the turno */
export type FaseTurno = 'antes' | 'en_curso' | 'despues';

/** One mark of the turno: a class starting/ending in a lab, the cierre de turno, or something already done */
export interface EventoTurno {
  /** Minutes since midnight */
  minuto: number;
  hora: string;
  texto: string;
  detalle: string | null;
  /** Something the user already did (apertura, cierre): shown with a check, never on the track */
  hecho: boolean;
}

/** Minutes since midnight of 'HH:MM:SS' or 'HH:MM' */
export function minutoDe(hora: string): number {
  return aMinutos(hora.slice(0, 5));
}

/** Turno length in minutes (a turno crossing midnight counts the next day's part) */
export function duracion(r: RangoTurno): number {
  const d = minutoDe(r.fin) - minutoDe(r.inicio);
  return d > 0 ? d : d + 24 * 60;
}

/**
 * Pure: `minuto` (since midnight) on the turno's own axis, where the turno runs from its start
 * to start + length. For a turno crossing midnight, a morning minute closer to the end of last
 * night's turno than to tonight's start belongs to last night's (+24 h); anything else is unchanged.
 */
export function minutoEnTurno(r: RangoTurno, minuto: number): number {
  const ini = minutoDe(r.inicio);
  const fin = ini + duracion(r);
  const dia = 24 * 60;
  if (fin <= dia || minuto >= ini) return minuto;
  return minuto + dia - fin < ini - minuto ? minuto + dia : minuto;
}

/** Pure: 0..1 of the turno elapsed at `minuto` (clamped) */
export function fraccionTurno(r: RangoTurno, minuto: number): number {
  const k = (minutoEnTurno(r, minuto) - minutoDe(r.inicio)) / duracion(r);
  return Math.max(0, Math.min(1, k));
}

/** Pure: before, during or after the turno at `minuto` */
export function faseTurno(r: RangoTurno, minuto: number): FaseTurno {
  const ini = minutoDe(r.inicio);
  const m = minutoEnTurno(r, minuto);
  if (m < ini) return 'antes';
  return m < ini + duracion(r) ? 'en_curso' : 'despues';
}

/** 257 -> { h: 4, min: 17 } */
export function horasMinutos(minutos: number): { h: number; min: number } {
  const m = Math.max(0, Math.round(minutos));
  return { h: Math.floor(m / 60), min: m % 60 };
}

/** Codes of a few labs: "LAB-01, LAB-03" or "5 laboratorios" */
function codigos(lista: string[]): string {
  return lista.length > 3 ? `${lista.length} laboratorios` : lista.join(', ');
}

/** Groups items by a key keeping first-seen order */
function agrupar<T>(lista: T[], clave: (x: T) => string): Map<string, T[]> {
  const mapa = new Map<string, T[]>();
  for (const x of lista) mapa.set(clave(x), [...(mapa.get(clave(x)) ?? []), x]);
  return mapa;
}

interface ClaseEnLab {
  inicio: string;
  fin: string;
  titulo: string;
  lab: string;
}

/**
 * Pure: the events of today's turno from real data only.
 * - Done: aperturas and cierres of labs registered today in this turno (`GET /mi-turno`).
 * - Classes starting or ending inside the turno in the labs of `GET /mi-turno`, from today's
 *   `GET /ocupaciones`; when that read failed (`ocupaciones` null), from each lab's class now/next.
 * - The cierre de turno at the end of the turno when the user still has to send it.
 */
export function eventosDelTurno(
  labs: readonly BloqueLab[],
  ocupaciones: readonly Ocupacion[] | null,
  rango: RangoTurno,
  cierre: { enviado: boolean; pendiente: boolean },
): EventoTurno[] {
  const eventos: EventoTurno[] = [];
  const ini = minutoDe(rango.inicio);
  const fin = ini + duracion(rango);
  const dentro = (m: number) => m >= ini && m <= fin;
  // Times after midnight of a turno crossing it count on the turno's axis (next day)
  const enTurno = (hora: string) => minutoEnTurno(rango, minutoDe(hora));

  for (const [tipo, texto] of [['apertura', 'Apertura de'], ['cierre_lab', 'Cierre de']] as const) {
    const hechos = labs.flatMap((l) => (l[tipo] ? [{ hora: l[tipo]!.hora, lab: l.codigo }] : []));
    for (const [hora, grupo] of agrupar(hechos, (x) => x.hora)) {
      eventos.push({ minuto: enTurno(hora), hora, texto: `${texto} ${codigos(grupo.map((g) => g.lab))}`, detalle: null, hecho: true });
    }
  }

  const codigoDe = new Map(labs.map((l) => [l.id, l.codigo]));
  const clases: ClaseEnLab[] = ocupaciones
    ? ocupaciones.filter((o) => codigoDe.has(o.ambiente_id))
      .map((o) => ({ inicio: hhmm(o.hora_inicio), fin: hhmm(o.hora_fin), titulo: o.titulo, lab: codigoDe.get(o.ambiente_id)! }))
    : labs.flatMap((l) => [l.clase_actual, l.proxima_clase].filter((c) => !!c)
      .map((c) => ({ inicio: hhmm(c!.hora_inicio), fin: hhmm(c!.hora_fin), titulo: c!.titulo, lab: l.codigo })));
  // The same class read twice (class now and next of the fallback) counts once
  const unicas = [...new Map(clases.map((c) => [`${c.lab}|${c.inicio}|${c.fin}`, c])).values()];

  for (const [campo, uno, varios] of [['inicio', 'Empieza', 'Empiezan'], ['fin', 'Termina', 'Terminan']] as const) {
    for (const [hora, grupo] of agrupar(unicas.filter((c) => dentro(enTurno(c[campo]))), (c) => c[campo])) {
      const g = grupo[0];
      eventos.push(grupo.length === 1
        ? { minuto: enTurno(hora), hora, texto: `${uno} ${g.titulo} en ${g.lab}`, detalle: null, hecho: false }
        : { minuto: enTurno(hora), hora, texto: `${varios} ${grupo.length} clases`, detalle: codigos([...new Set(grupo.map((c) => c.lab))]), hecho: false });
    }
  }

  // A sent cierre has no time in `GET /mi-turno`: the page shows its state next to the actions
  if (!cierre.enviado && cierre.pendiente) {
    eventos.push({ minuto: fin, hora: hhmm(rango.fin), texto: 'Cierre de turno', detalle: 'Envía tu cierre antes de irte.', hecho: false });
  }

  return eventos.sort((a, b) => a.minuto - b.minuto || Number(b.hecho) - Number(a.hecho));
}

/** Pure: the first event still to come at `minuto` (null when nothing is left) */
export function proximoEvento(eventos: readonly EventoTurno[], minuto: number): EventoTurno | null {
  return eventos.find((e) => !e.hecho && e.minuto > minuto) ?? null;
}
