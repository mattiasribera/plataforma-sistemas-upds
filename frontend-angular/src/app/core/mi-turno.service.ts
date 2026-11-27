import { inject, Injectable } from '@angular/core';
import { ApiService } from './api.service';
import { TurnoCodigo } from './modelos';
import { Prestamo } from './prestamos';
import { TurnoHoy } from './suplencias';

/** A class (or event) of a lab today: `GET /mi-turno` blocks `clase_actual` / `proxima_clase` */
export interface ClaseLab {
  titulo: string;
  detalle: string | null;
  origen: string;
  hora_inicio: string;
  hora_fin: string;
}

/** Today's apertura / cierre ticket of a lab in the turno */
export interface TicketLabHoy {
  atencion_id: number;
  hora: string;
  autor: string | null;
  /** Its open/close checklist (A2): answers ok / with a problem; null when not answered */
  checklist: { id: number; ok: number; problemas: number } | null;
}

/** One laboratory block of "Mi turno" */
export interface BloqueLab {
  id: number;
  codigo: string;
  nombre: string | null;
  color: string;
  estado: string;
  clase_actual: ClaseLab | null;
  proxima_clase: ClaseLab | null;
  pcs_no_operativas: { id: number; etiqueta: string; estado: string }[];
  bajas_pendientes: { id: number; pc_id: number; etiqueta: string; motivo: string; solicitado_en: string }[];
  objetos_en_custodia: { id: number; nombre: string; encontrado_en: string; vencido: boolean }[];
  apertura: TicketLabHoy | null;
  cierre_lab: TicketLabHoy | null;
}

/** Response of `GET /mi-turno` */
export interface MiTurno {
  fecha: string;
  hora: string;
  perfil: { id: string; nombre_completo: string; rol: string };
  /** The turno shown (the active one, or the one asked with `?turno=`); null without one */
  turno: {
    codigo: TurnoCodigo; nombre: string; hora_inicio?: string; hora_fin?: string; en_horario?: boolean;
    origen?: 'propio' | 'suplencia'; titular?: string | null;
  } | null;
  /** Every turno of the requester today: own (unless covered) and covered ones, by start time */
  turnos: TurnoHoy[];
  /** The active one: open work session, else running now, else the next one, else the last one */
  turno_activo: TurnoCodigo | null;
  /** Turno used for today's tickets and cierre: own turno, or the clock's */
  turno_referencia: TurnoCodigo;
  /** The requester's cierre de turno of today, if written */
  cierre: { id: number; estado: string } | null;
  labs: BloqueLab[];
  /** Every open loan of every lab, oldest first (the next shift sees them too) */
  prestamos_abiertos: Prestamo[];
}

/** "Mi turno" home of the auxiliares and the encargado */
@Injectable({ providedIn: 'root' })
export class MiTurnoService {
  private readonly api = inject(ApiService);

  /** `turno`: view another of the requester's turnos of today (double shift) */
  cargar(turno: TurnoCodigo | null = null): Promise<MiTurno> {
    return this.api.get<MiTurno>('/mi-turno', turno ? { turno } : undefined);
  }
}
