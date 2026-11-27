import { aIso, deIso, diaIso, sumarDias } from './fechas';

/**
 * ISO weeks for the weekly lab report (`GET /asignacion/reportes/semanal?semana=YYYY-Www`).
 * Weeks start on Monday; week 1 is the one holding the year's first Thursday.
 */

export interface RangoSemana {
  desde: string;
  hasta: string;
}

/** ISO week ('YYYY-Www') of a 'YYYY-MM-DD' date */
export function semanaIso(fecha: string): string {
  const isodow = diaIso(fecha);
  // The Thursday of this week decides the ISO year
  const jueves = deIso(sumarDias(fecha, 4 - isodow));
  const anio = jueves.getFullYear();
  const primero = new Date(anio, 0, 1);
  const numero = Math.floor(Math.round((jueves.getTime() - primero.getTime()) / 86_400_000) / 7) + 1;
  return `${anio}-W${String(numero).padStart(2, '0')}`;
}

/** Monday and Sunday ('YYYY-MM-DD') of an ISO week */
export function rangoSemana(semana: string): RangoSemana {
  const [anio, numero] = semana.split('-W').map(Number);
  // January 4th is always in week 1
  const cuatro = aIso(new Date(anio, 0, 4));
  const isodow = diaIso(cuatro);
  const desde = sumarDias(cuatro, 1 - isodow + (numero - 1) * 7);
  return { desde, hasta: sumarDias(desde, 6) };
}

/** The ISO week `semanas` weeks after (or before, when negative) `semana` */
export function moverSemana(semana: string, semanas: number): string {
  return semanaIso(sumarDias(rangoSemana(semana).desde, semanas * 7));
}

/** File name the API gives the PDF */
export function nombrePdfSemana(semana: string): string {
  return `reporte-semanal-${semana}.pdf`;
}

/** Longest custom range the API accepts (`MAX_DIAS` of the report service) */
export const MAX_DIAS_RANGO = 31;

/** What the report covers: one ISO week, or a custom `desde`–`hasta` range */
export type SeleccionReporte =
  | { modo: 'semana'; semana: string }
  | { modo: 'rango'; desde: string; hasta: string };

/** Query of `GET /reportes/semanal` and `/semanal.pdf` for a selection */
export function parametrosReporte(s: SeleccionReporte): Record<string, string> {
  return s.modo === 'semana' ? { semana: s.semana } : { desde: s.desde, hasta: s.hasta };
}

/** Same checks as the API (`resolver_rango`); '' when the range can be reported */
export function errorRango(desde: string, hasta: string): string {
  if (!desde || !hasta) return 'Indica las dos fechas del rango.';
  if (hasta < desde) return 'La fecha final no puede ser anterior a la inicial.';
  const dias = Math.round((deIso(hasta).getTime() - deIso(desde).getTime()) / 86_400_000) + 1;
  if (dias > MAX_DIAS_RANGO) return `El rango puede tener como máximo ${MAX_DIAS_RANGO} días.`;
  return '';
}

/** Local file name of the PDF: the week's API name, or the range's dates */
export function nombrePdfReporte(s: SeleccionReporte): string {
  return s.modo === 'semana' ? nombrePdfSemana(s.semana) : `reporte-${s.desde}_${s.hasta}.pdf`;
}

/** `GET /reportes/semanal` (services/asignacion/reporte_semanal.generar) */
export interface ReporteSemanal {
  semana: string;
  desde: string;
  hasta: string;
  generado_en: string;
  ocupacion: {
    ambiente_id: number;
    codigo: string;
    horas_disponibles: number;
    horas_ocupadas: number;
    por_origen: Record<string, number>;
    porcentaje: number | null;
  }[];
  operatividad: { ambiente_id: number; codigo: string; pcs: number; porcentaje: number | null }[];
  cesiones: { fecha: string; hora_inicio: string; hora_fin: string; laboratorio: string | null; materia: string; docente: string; receptor: string }[];
  reubicaciones: {
    fecha: string; hora_inicio: string; hora_fin: string; origen: string | null; destino: string | null;
    aula_destino: string | null; materia: string; motivo: string;
  }[];
  tickets: {
    total: number;
    resueltos: number;
    pendientes: number;
    por_tipo: { tipo: string; total: number; resueltos: number; pendientes: number }[];
    top_fallas: { nombre: string; total: number }[];
  };
  escalaciones: { total: number; resueltas: number; devueltas: number };
}
