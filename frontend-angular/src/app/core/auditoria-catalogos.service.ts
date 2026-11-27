import { inject, Injectable } from '@angular/core';
import { ApiService } from './api.service';

/** Catalog tables the DB trigger audits (migration 0041) and their readable name */
export const TABLAS_AUDITADAS: Record<string, string> = {
  carreras: 'Carreras',
  materias: 'Materias',
  docentes: 'Docentes',
  docente_carreras: 'Docente ↔ carrera',
  docente_materias: 'Docente ↔ materia',
  ambientes: 'Ambientes',
  ambiente_pcs: 'PCs de laboratorio',
  feriados: 'Feriados',
  software: 'Software',
  ambiente_software: 'Software por laboratorio',
  plantillas_atencion: 'Plantillas de atención',
  checklist_items: 'Ítems del checklist',
  guias: 'Guías rápidas',
  horarios_turno: 'Horarios de turno',
  vencimientos: 'Vencimientos',
};

export type AccionCatalogo = 'insert' | 'update' | 'delete';

/** One row of GET /api/asignacion/auditoria-catalogos */
export interface CambioCatalogo {
  id: number;
  tabla: string;
  /** Primary key as text; composite keys joined with '/' */
  registro: string;
  /** Readable name of the record when it changed */
  etiqueta: string | null;
  accion: AccionCatalogo;
  /** Perfil id; null = sistema (SQL script, seed, migration) */
  actor_id: string | null;
  actor_nombre: string | null;
  /** Update: only the changed keys; insert: null */
  antes: Record<string, unknown> | null;
  /** Update: only the changed keys; delete: null */
  despues: Record<string, unknown> | null;
  creado_en: string;
}

export interface PaginaCambiosCatalogo {
  total: number;
  filas: CambioCatalogo[];
}

export interface ActorAuditoria {
  id: string;
  nombre: string | null;
}

/** Filters; empty values mean "all". Dates are ISO days (La Paz), both ends included */
export interface FiltroAuditoriaCatalogos {
  tabla: string;
  actor: string;
  registro: string;
  desde: string | null;
  hasta: string | null;
}

export const FILTRO_CATALOGOS_VACIO: FiltroAuditoriaCatalogos = { tabla: '', actor: '', registro: '', desde: null, hasta: null };

/**
 * Read-only trail of catalog edits. Same rule as the Soporte audit: only a Jefe
 * or a user with dashboard gets an answer (403 for anyone else).
 */
@Injectable({ providedIn: 'root' })
export class AuditoriaCatalogosService {
  private readonly api = inject(ApiService);

  listar(filtro: FiltroAuditoriaCatalogos, pagina: number, porPagina: number): Promise<PaginaCambiosCatalogo> {
    const params: Record<string, string | number> = { pagina, por_pagina: porPagina };
    if (filtro.tabla) params['tabla'] = filtro.tabla;
    if (filtro.actor) params['actor'] = filtro.actor;
    if (filtro.registro.trim()) params['registro'] = filtro.registro.trim();
    if (filtro.desde) params['desde'] = filtro.desde;
    if (filtro.hasta) params['hasta'] = filtro.hasta;
    return this.api.get<PaginaCambiosCatalogo>('/auditoria-catalogos', params);
  }

  actores(): Promise<ActorAuditoria[]> {
    return this.api.get<ActorAuditoria[]>('/auditoria-catalogos/actores');
  }
}
