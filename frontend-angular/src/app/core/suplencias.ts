import { TurnoCodigo } from './modelos';

export type EstadoSuplencia = 'pendiente' | 'aprobada' | 'rechazada' | 'cancelada';

export const ESTADO_SUPLENCIA: Record<EstadoSuplencia, string> = {
  pendiente: 'Pendiente', aprobada: 'Aprobada', rechazada: 'Rechazada', cancelada: 'Cancelada',
};

const NOMBRE_TURNO: Record<TurnoCodigo, string> = { M: 'Mañana', MD: 'Mediodía', T: 'Tarde', N: 'Noche' };

/** A cover as `GET /suplencias` returns it */
export interface Suplencia {
  id: number;
  fecha: string;
  turno: TurnoCodigo;
  estado: EstadoSuplencia;
  motivo: string;
  nota_resolucion: string | null;
  ambiente_id: number | null;
  resuelta_en: string | null;
  creado_en: string;
  resuelta_por: string | null;
  titular: { id: string; nombre_completo: string };
  suplente: { id: string; nombre_completo: string };
  ambiente: { codigo: string } | null;
  solicitada_por: string | null;
  resuelta_por_nombre: string | null;
  /** That date's hours of the turno */
  hora_inicio: string | null;
  hora_fin: string | null;
}

/** Body of `POST /suplencias` (`titular_id` only for equipo editar) */
export interface SuplenciaNueva {
  fecha: string;
  turno: TurnoCodigo;
  suplente_id: string;
  motivo: string;
  titular_id?: string | null;
  ambiente_id?: number | null;
}

/** One turno a person works today: own or covered (`GET /mi-turno` `turnos`, `/turnos/del-dia` `turnos`) */
export interface TurnoHoy {
  turno: TurnoCodigo;
  nombre?: string;
  hora_inicio: string | null;
  hora_fin: string | null;
  origen: 'propio' | 'suplencia';
  titular: string | null;
}

/** The request form before it is sent */
export interface FormSolicitud {
  fecha: string;
  turno: TurnoCodigo | null;
  suplente_id: string | null;
  motivo: string;
}

/** 'Suplencia de Ana Pérez' for a covered turno, '' for an own one */
export function chipSuplencia(t: { origen?: TurnoHoy['origen']; titular?: string | null }): string {
  return t.origen === 'suplencia' ? `Suplencia de ${t.titular ?? 'otra persona'}` : '';
}

/** 'Tarde · 14:30–18:30' */
export function etiquetaTurnoHoy(t: Pick<TurnoHoy, 'turno' | 'hora_inicio' | 'hora_fin'>): string {
  const nombre = NOMBRE_TURNO[t.turno] ?? t.turno;
  return t.hora_inicio && t.hora_fin ? `${nombre} · ${t.hora_inicio.slice(0, 5)}–${t.hora_fin.slice(0, 5)}` : nombre;
}

/** 'Tarde 20/10 · 14:30–18:30 · Bruno Díaz cubre a Ana Pérez' */
export function textoSuplencia(s: Suplencia): string {
  const [, mes, dia] = s.fecha.split('-');
  const horas = s.hora_inicio && s.hora_fin ? ` · ${s.hora_inicio}–${s.hora_fin}` : '';
  return `${NOMBRE_TURNO[s.turno]} ${dia}/${mes}${horas} · ${s.suplente.nombre_completo} cubre a ${s.titular.nombre_completo}`;
}

/** First problem of the request form, or null when it can be sent (`hoy` = 'YYYY-MM-DD', La Paz) */
export function errorSolicitud(f: FormSolicitud, hoy: string): string | null {
  if (!f.fecha || f.fecha < hoy) return 'Esa fecha ya pasó.';
  if (!f.turno) return 'Elige el turno que necesitas cubrir.';
  if (!f.suplente_id) return 'Elige quién te cubre.';
  if (f.motivo.trim().length < 3) return 'Escribe el motivo (al menos 3 letras).';
  return null;
}

/** The titular (or who asked) cancels a pending cover; equipo editar also an approved one */
export function puedeCancelar(s: Suplencia, perfilId: string | null | undefined, gestiona: boolean): boolean {
  if (gestiona) return s.estado === 'pendiente' || s.estado === 'aprobada';
  return s.estado === 'pendiente' && !!perfilId && s.titular.id === perfilId;
}
