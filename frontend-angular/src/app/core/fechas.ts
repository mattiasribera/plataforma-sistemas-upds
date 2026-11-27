/**
 * Utilidades de fechas y horas.
 * Todas las fechas se manejan como texto 'YYYY-MM-DD' en hora local
 * para evitar desfases por zona horaria.
 */

import { environment } from '../../environments/environment';

/** Nombres de días ISO (1 = lunes … 7 = domingo) */
export const DIAS_SEMANA = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
export const DIAS_CORTOS = ['', 'Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá', 'Do'];
export const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto',
  'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

/** Convierte un Date a 'YYYY-MM-DD' (hora local) */
export function aIso(fecha: Date): string {
  const anio = fecha.getFullYear();
  const mes = String(fecha.getMonth() + 1).padStart(2, '0');
  const dia = String(fecha.getDate()).padStart(2, '0');
  return `${anio}-${mes}-${dia}`;
}

/** Convierte 'YYYY-MM-DD' a Date local (a medianoche) */
export function deIso(texto: string): Date {
  const [anio, mes, dia] = texto.split('-').map(Number);
  return new Date(anio, mes - 1, dia);
}

/**
 * Today ('YYYY-MM-DD') as a business date: the day in the university time zone, not the
 * device's (after midnight in La Paz a device whose zone is behind it still reads yesterday).
 */
export function hoyIso(): string {
  return fechaActual(environment.zonaHoraria);
}

/** Suma días a una fecha ISO */
export function sumarDias(texto: string, dias: number): string {
  const fecha = deIso(texto);
  fecha.setDate(fecha.getDate() + dias);
  return aIso(fecha);
}

/** Día ISO de la semana (1 = lunes … 7 = domingo) */
export function diaIso(texto: string): number {
  const dia = deIso(texto).getDay();
  return dia === 0 ? 7 : dia;
}

/** Lista de fechas entre dos fechas (incluidas) */
export function rangoFechas(desde: string, hasta: string): string[] {
  const resultado: string[] = [];
  let actual = desde;
  while (actual <= hasta) {
    resultado.push(actual);
    actual = sumarDias(actual, 1);
  }
  return resultado;
}

/** '19:00:00' -> '19:00' */
export function hhmm(hora: string | null | undefined): string {
  return hora ? hora.slice(0, 5) : '';
}

/** '19:30' -> minutos desde medianoche */
export function aMinutos(hora: string): number {
  const [h, m] = hora.split(':').map(Number);
  return h * 60 + (m || 0);
}

/** ¿Se solapan dos rangos de horas? */
export function seSolapan(ini1: string, fin1: string, ini2: string, fin2: string): boolean {
  return aMinutos(ini1) < aMinutos(fin2) && aMinutos(ini2) < aMinutos(fin1);
}

/**
 * Display convention for dates shown to people (one formatter for the whole app):
 * - 'fecha'      dd/mm/yyyy          → 08/10/2026 (default; lists, tables, messages, CSV)
 * - 'fechaHora'  dd/mm/yyyy HH:mm    → 08/10/2026 14:30 (instants: created, resolved, validated…)
 * - 'larga'      weekday dd/mm/yyyy  → miércoles 08/10/2026 (headings, day titles)
 * - 'largaHora'  weekday + time      → miércoles 08/10/2026 14:30 (shift closures, news)
 * - 'corta'      dd/mm               → 08/10, only where space is tight: calendar cells, week headers, chips
 * - 'cortaHora'  dd/mm HH:mm         → same restriction as 'corta'
 * - 'hora'       HH:mm (24 h)
 * API payloads stay ISO ('YYYY-MM-DD' or ISO instants). 'YYYY-MM-DD' strings are calendar dates and
 * are never shifted; instants are shown in the browser's timezone (La Paz), exactly as DatePipe did.
 */
export type EstiloFecha = 'fecha' | 'fechaHora' | 'larga' | 'largaHora' | 'corta' | 'cortaHora' | 'hora';

const dos = (n: number) => String(n).padStart(2, '0');

/** Parses a calendar date ('YYYY-MM-DD'), an ISO instant or a Date; null when it is not a date */
function aFecha(valor: string | Date): Date | null {
  if (valor instanceof Date) return Number.isNaN(valor.getTime()) ? null : valor;
  if (/^\d{4}-\d{2}-\d{2}$/.test(valor)) return deIso(valor);
  const fecha = new Date(valor);
  return Number.isNaN(fecha.getTime()) ? null : fecha;
}

/** Formats a date for people (see the convention above); empty for null, the input itself when unparseable */
export function formatoFecha(valor: string | Date | null | undefined, estilo: EstiloFecha = 'fecha'): string {
  if (valor == null || valor === '') return '';
  const f = aFecha(valor);
  if (!f) return String(valor);
  const corta = `${dos(f.getDate())}/${dos(f.getMonth() + 1)}`;
  const fecha = `${corta}/${f.getFullYear()}`;
  const hora = `${dos(f.getHours())}:${dos(f.getMinutes())}`;
  const dia = DIAS_SEMANA[f.getDay() === 0 ? 7 : f.getDay()].toLowerCase();
  switch (estilo) {
    case 'fechaHora': return `${fecha} ${hora}`;
    case 'larga': return `${dia} ${fecha}`;
    case 'largaHora': return `${dia} ${fecha} ${hora}`;
    case 'corta': return corta;
    case 'cortaHora': return `${corta} ${hora}`;
    case 'hora': return hora;
    default: return fecha;
  }
}

/** 'martes 13/10/2026' */
export function fechaLarga(texto: string): string {
  // Not a date (e.g. an empty date field or a missing value): empty, the screen never breaks
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texto ?? '')) return '';
  return formatoFecha(texto, 'larga');
}

/** '13/10/2026' */
export function fechaNumerica(texto: string): string {
  return formatoFecha(texto, 'fecha');
}

/** '13/10': only for calendar cells, week headers and chips */
export function fechaCorta(texto: string): string {
  return formatoFecha(texto, 'corta');
}

/** Hora actual 'HH:MM' en la zona horaria de la universidad */
export function horaActual(zonaHoraria: string): string {
  return new Intl.DateTimeFormat('es-BO', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: zonaHoraria })
    .format(new Date());
}

/** Fecha actual 'YYYY-MM-DD' en la zona horaria de la universidad */
export function fechaActual(zonaHoraria: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: zonaHoraria }).format(new Date());
}

/** Suma meses a una fecha ISO (si el día no existe, usa el último del mes) */
export function sumarMeses(texto: string, meses: number): string {
  const fecha = deIso(texto);
  const dia = fecha.getDate();
  const destino = new Date(fecha.getFullYear(), fecha.getMonth() + meses, 1);
  const ultimo = new Date(destino.getFullYear(), destino.getMonth() + 1, 0).getDate();
  destino.setDate(Math.min(dia, ultimo));
  return aIso(destino);
}

/** Texto de duración: "6 meses y 5 días" */
export function textoDuracion(desde: string, hasta: string): string {
  let meses = 0;
  while (sumarMeses(desde, meses + 1) <= sumarDias(hasta, 1)) meses++;
  const resto = rangoFechas(sumarMeses(desde, meses), hasta).length;
  const partes: string[] = [];
  if (meses) partes.push(`${meses} ${meses === 1 ? 'mes' : 'meses'}`);
  if (resto > 0) partes.push(`${resto} ${resto === 1 ? 'día' : 'días'}`);
  return partes.join(' y ') || '1 día';
}

/** Greeting for a time of day ("HH:MM"): mornings until 12:00, afternoons until 19:00 */
export function saludoDelDia(hora: string): string {
  const m = aMinutos(hora);
  return m < 12 * 60 ? 'Buenos días' : m < 19 * 60 ? 'Buenas tardes' : 'Buenas noches';
}
