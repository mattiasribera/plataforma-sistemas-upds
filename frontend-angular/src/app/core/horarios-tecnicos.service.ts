import { inject, Injectable } from '@angular/core';
import { ApiRaizService } from './api.service';

/** One stored shift of a Técnico or Jefe for one weekday of a module (HorarioOut) */
export interface HorarioTecnico {
  id: number;
  usuario_id: number;
  nombre: string;
  label: string;
  /** 1 = lunes … 7 = domingo */
  dia_semana: number;
  hora_inicio1: string | null;
  hora_fin1: string | null;
  hora_inicio2: string | null;
  hora_fin2: string | null;
  periodo_id: number;
}

/** One row of POST /api/horarios/lote (AsignarIn); the label is derived by the API */
export interface AsignacionHorario {
  usuario_id: number;
  dia_semana: number;
  periodo_id: number;
  hora_inicio1: string | null;
  hora_fin1: string | null;
  hora_inicio2: string | null;
  hora_fin2: string | null;
}

/** One academic module (PeriodoOut); dates are ISO `YYYY-MM-DD` */
export interface Periodo {
  id: number;
  nombre: string;
  fecha_inicio: string;
  fecha_fin: string;
  /** The module in force today (La Paz): the latest one that has started */
  vigente: boolean;
}

/** A fixed block of the day and the Técnicos that cover it (CoberturaFranja) */
export interface FranjaCobertura {
  franja: string;
  hora: string;
  tecnicos: string[];
}

/** GET /api/horarios/cobertura: Monday stands for lunes–viernes, plus Saturday */
export interface CoberturaHorarios {
  /** null when no module has started yet */
  periodo_id: number | null;
  laborable: FranjaCobertura[];
  sabado: FranjaCobertura[];
}

/**
 * Shifts of the Soporte Técnicos and Jefes per academic module (`/api/horarios`), not the
 * auxiliares' horarios-turno. Reads: everyone (non-privileged users only get
 * their own rows); writes: Jefe or dashboard flag (backend `is_privileged`).
 */
@Injectable({ providedIn: 'root' })
export class HorariosTecnicosService {
  private readonly api = inject(ApiRaizService);

  /** Every academic module, ordered by start date */
  periodos(): Promise<Periodo[]> {
    return this.api.get<Periodo[]>('/horarios/periodos');
  }

  listar(periodoId: number): Promise<HorarioTecnico[]> {
    return this.api.get<HorarioTecnico[]>('/horarios', { periodo_id: periodoId });
  }

  cobertura(periodoId: number): Promise<CoberturaHorarios> {
    return this.api.get<CoberturaHorarios>('/horarios/cobertura', { periodo_id: periodoId });
  }

  /** Upsert by (usuario, módulo, día); the API rejects an empty list */
  guardarLote(asignaciones: AsignacionHorario[]): Promise<void> {
    return this.api.post<void>('/horarios/lote', { asignaciones });
  }

  /** Removes the shift of one person for one weekday of the module (no-op if none) */
  borrarDia(usuarioId: number, periodoId: number, diaSemana: number): Promise<void> {
    const q = new URLSearchParams({ usuario_id: String(usuarioId), periodo_id: String(periodoId), dia_semana: String(diaSemana) });
    return this.api.delete(`/horarios?${q.toString()}`);
  }
}
