import { inject, Injectable } from '@angular/core';
import { ApiService } from './api.service';

/** What a plan maintains: a lab (module `laboratorios`) or an office asset (`inventario`) */
export type ObjetivoMantenimiento = 'laboratorio' | 'activo';
/** verde > 7 days left, amarillo 0..7, rojo overdue (computed by the API, La Paz date) */
export type SemaforoMantenimiento = 'verde' | 'amarillo' | 'rojo';

/** A preventive maintenance plan (`horarios.mantenimiento_planes`, migration 0057) */
export interface PlanMantenimiento {
  id: number;
  objetivo: ObjetivoMantenimiento;
  ambiente_id: number | null;
  ambiente_codigo: string | null;
  activo_id: number | null;
  activo_codigo: string | null;
  titulo: string;
  descripcion: string | null;
  frecuencia_dias: number;
  /** false = paused (no aviso) */
  activo: boolean;
  ultimo_en: string | null;
  /** Next due date (ISO date, La Paz) */
  proximo: string;
  dias_restantes: number;
  /** Days since the last registro (null when never done) */
  dias_desde: number | null;
  semaforo: SemaforoMantenimiento;
  creado_por: number | null;
  creado_por_nombre: string | null;
  created_at: string;
  updated_at: string;
  total_registros: number;
}

/** One time the maintenance was done (manual or from a resolved preventivo ticket) */
export interface RegistroMantenimiento {
  id: number;
  plan_id: number;
  realizado_en: string;
  notas: string | null;
  usuario_id: number | null;
  usuario: string | null;
  /** Lab preventivo ticket that registered it, if any */
  atencion_id: number | null;
  created_at: string;
}

export interface PlanDatos {
  objetivo: ObjetivoMantenimiento;
  ambiente_id: number | null;
  activo_id: number | null;
  titulo: string;
  descripcion: string | null;
  frecuencia_dias: number;
  activo: boolean;
}

export interface FiltroPlanes {
  objetivo?: ObjetivoMantenimiento | null;
  ambienteId?: number | null;
  activoId?: number | null;
  semaforo?: SemaforoMantenimiento | null;
  /** true = only running plans, false = only paused, null/undefined = both */
  activo?: boolean | null;
}

/** Preventive maintenance plans (`/mantenimiento`): read with `ver`, manage with `editar` of the plan's module */
@Injectable({ providedIn: 'root' })
export class MantenimientoService {
  private readonly api = inject(ApiService);

  listar(filtro: FiltroPlanes = {}): Promise<PlanMantenimiento[]> {
    const params: Record<string, string | number | boolean> = {};
    if (filtro.objetivo) params['objetivo'] = filtro.objetivo;
    if (filtro.ambienteId) params['ambiente_id'] = filtro.ambienteId;
    if (filtro.activoId) params['activo_id'] = filtro.activoId;
    if (filtro.semaforo) params['semaforo'] = filtro.semaforo;
    if (filtro.activo != null) params['activo'] = filtro.activo;
    return this.api.get<PlanMantenimiento[]>('/mantenimiento/planes', params);
  }

  ver(id: number): Promise<PlanMantenimiento> {
    return this.api.get<PlanMantenimiento>(`/mantenimiento/planes/${id}`);
  }

  crear(datos: PlanDatos): Promise<PlanMantenimiento> {
    return this.api.post<PlanMantenimiento>('/mantenimiento/planes', datos);
  }

  actualizar(id: number, datos: PlanDatos): Promise<PlanMantenimiento> {
    return this.api.put<PlanMantenimiento>(`/mantenimiento/planes/${id}`, datos);
  }

  eliminar(id: number): Promise<void> {
    return this.api.delete(`/mantenimiento/planes/${id}`);
  }

  registros(id: number): Promise<RegistroMantenimiento[]> {
    return this.api.get<RegistroMantenimiento[]>(`/mantenimiento/planes/${id}/registros`);
  }

  /** Register a maintenance done now (moves the due date) */
  registrar(id: number, notas: string | null): Promise<RegistroMantenimiento> {
    return this.api.post<RegistroMantenimiento>(`/mantenimiento/planes/${id}/registros`, { notas });
  }
}
