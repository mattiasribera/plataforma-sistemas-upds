/**
 * Competencia de auxiliares by period (upstream scripts 45-47): pure helpers
 * of the page. Unit: the ticket (registered + collaborated); opening /
 * closing a lab counts 1 even if it was saved once per PC.
 */

/** Row of the ranking (horarios.fn_ranking_competencia) */
export interface FilaRanking {
  id: string;
  nombre: string;
  tickets: number;
  registrados: number;
  colaboraciones: number;
  por_tipo: Partial<Record<string, number>>;
  cierres: number;
  retrasos: number;
}

/** A closed period (one meeting) with the ranking stored that day */
export interface PeriodoCompetencia {
  id: number;
  desde: string;
  hasta: string;
  nota: string | null;
  /** Who closed it */
  autor: string | null;
  ranking: FilaRanking[];
}

/** `GET /competencia` */
export interface Competencia {
  desde: string;
  ranking: FilaRanking[];
  periodos: PeriodoCompetencia[];
}

/** Tickets per tipo, in table order */
export const TIPOS_COMPETENCIA: readonly { tipo: string; texto: string; corto: string }[] = [
  { tipo: 'correctivo', texto: 'Mant. correctivo (reparar PC)', corto: 'Correct.' },
  { tipo: 'preventivo', texto: 'Mant. preventivo', corto: 'Prevent.' },
  { tipo: 'programas', texto: 'Programas', corto: 'Progr.' },
  { tipo: 'docente', texto: 'Atención a docente', corto: 'Docente' },
  { tipo: 'personal', texto: 'Atención personal', corto: 'Personal' },
  { tipo: 'apertura_lab', texto: 'Abrir laboratorio', corto: 'Abrir' },
  { tipo: 'cierre_lab', texto: 'Cerrar laboratorio', corto: 'Cerrar' },
];

/** Largest ticket count (at least 1, for bar widths) */
export function topeTickets(filas: readonly FilaRanking[]): number {
  return Math.max(1, ...filas.map((f) => f.tickets));
}

/** Who had the fewest tickets (only when there is more than one) */
export function ultimoDelRanking(filas: readonly FilaRanking[]): FilaRanking | null {
  return filas.length > 1 ? filas[filas.length - 1] : null;
}

/** Total tickets of a ranking */
export function totalTickets(filas: readonly FilaRanking[]): number {
  return filas.reduce((s, f) => s + f.tickets, 0);
}

export const CABECERA_CSV_COMPETENCIA: readonly string[] = [
  'Puesto', 'Auxiliar', 'Tickets', 'Registró', 'Colaboró', ...TIPOS_COMPETENCIA.map((t) => t.texto), 'Cierres de turno', 'Retrasos',
];

/** CSV rows of a ranking (missing tipos are 0) */
export function filasCsvCompetencia(filas: readonly FilaRanking[]): (string | number)[][] {
  return filas.map((f, i) => [
    i + 1, f.nombre, f.tickets, f.registrados, f.colaboraciones, ...TIPOS_COMPETENCIA.map((t) => f.por_tipo[t.tipo] ?? 0), f.cierres, f.retrasos,
  ]);
}
