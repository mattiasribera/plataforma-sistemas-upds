import { inject, Injectable } from '@angular/core';
import { ApiRaizService } from './api.service';

/** A Soporte ticket is born solved, or stays pending (assigned to a technician) */
export type EstadoAtencionSoporte = 'resuelta' | 'pendiente';
/** Why a ticket waits (backend `MotivoPendiente`) */
export type MotivoPendiente = 'repuesto' | 'garantia' | 'visita' | 'otro';

/** One Soporte attention as GET /api/atenciones returns it (AtencionOut) */
export interface AtencionSoporte {
  id: number;
  usuario_id: number;
  usuario_nombre: string;
  area_solicitante: string;
  grupo_padre_id: number | null;
  grupo_padre_nombre: string | null;
  grupo_id: number | null;
  grupo_nombre: string | null;
  area_id: number | null;
  area_nombre: string | null;
  medio_solicitud: string;
  usuario_solicitante: string;
  categoria: string;
  descripcion: string;
  /** Null only while the ticket is pending */
  solucion: string | null;
  observaciones: string | null;
  enlace_apoyo: string | null;
  colaborador_id: number | null;
  colaborador_nombre: string | null;
  /** ISO date (YYYY-MM-DD) */
  fecha_registro: string;
  fuera_de_turno: boolean;
  created_at: string;
  estado: EstadoAtencionSoporte;
  /** 1 Alta, 2 Media, 3 Baja */
  prioridad: number | null;
  asignado_a_id: number | null;
  asignado_a_nombre: string | null;
  motivo_pendiente: MotivoPendiente | null;
  resuelta_en: string | null;
  resuelta_por_id: number | null;
  resuelta_por_nombre: string | null;
  /** Lab ticket this one was escalated from */
  atencion_lab_id: number | null;
  /** The técnico's own running number (their 124th ticket is 124); pending in the API, the ticket shows the id meanwhile */
  numero_tecnico?: number | null;
  /** Office asset the ticket is about (horarios.activos, migration 0050) */
  activo_id?: number | null;
  /** Guide applied (horarios.guias, migration 0056) */
  guia_id?: number | null;
  /** Insumos consumed when it was resolved (salidas linked to the ticket, migration 0051) */
  insumos_usados?: InsumoUsado[];
  /** Pendientes inbox only: whole minutes since `created_at` (API clock) and its traffic light */
  edad_minutos?: number;
  semaforo?: 'verde' | 'amarillo' | 'rojo';
}

export interface InsumoUsado {
  insumo_id: number;
  codigo: string;
  nombre: string;
  unidad: string;
  cantidad: number;
}

/** Body of PUT /api/atenciones/{id}: only the fields that are sent change */
export interface CambiosAtencionSoporte {
  medio_solicitud?: string;
  usuario_solicitante?: string;
  categoria?: string;
  descripcion?: string;
  solucion?: string;
  observaciones?: string;
  enlace_apoyo?: string;
  fecha_registro?: string;
  grupo_padre_id?: number;
  grupo_id?: number;
  area_id?: number;
  colaborador_id?: number;
  /** Links an office asset; leaving it out keeps the current link, null unlinks it */
  activo_id?: number | null;
}

/** One row of POST /api/atenciones/batch (AtencionCreate), as Django `_item_nueva_desde_post` builds it */
export interface NuevaAtencionSoporte {
  /** Always empty: the backend derives the legacy name from the área or dependencia */
  area_solicitante: string;
  grupo_padre_id: number | null;
  grupo_id: number | null;
  area_id: number | null;
  medio_solicitud: string;
  usuario_solicitante: string;
  categoria: string;
  descripcion: string;
  /** Null for a pending row */
  solucion: string | null;
  observaciones: string | null;
  enlace_apoyo: string | null;
  colaborador_id: number | null;
  /** ISO date (YYYY-MM-DD) */
  fecha_registro: string;
  /** Missing in drafts saved before pending tickets existed: solved */
  estado?: EstadoAtencionSoporte;
  /** Pending rows: 1 Alta, 2 Media, 3 Baja (the backend copies the area's criticality when null) */
  prioridad?: number | null;
  motivo_pendiente?: MotivoPendiente | null;
  /** Optional office asset the ticket is about */
  activo_id?: number | null;
  /** Optional guide applied (solved rows) */
  guia_id?: number | null;
}

/** GET /api/jerarquia/arbol: sector (padre) › dependencia (grupo) › área */
export interface ArbolJerarquia {
  padres: { id: number; nombre: string; orden: number }[];
  grupos: { id: number; grupo_padre_id: number; nombre: string }[];
  /** `criticidad` 1 Alta, 2 Media, 3 Baja: default priority of a pending ticket there */
  areas: { id: number; grupo_padre_id: number; grupo_id: number | null; nombre: string; criticidad?: number }[];
}

/** Soporte user (GET /api/usuarios), only the fields this area reads */
export interface UsuarioSoporte {
  id: number;
  display_name: string;
  role: string;
  activo: boolean;
}

/** Filters of the Soporte list, applied by the API (`usuarioId` only for soporte_gestion ver) */
export interface FiltroAtencionesSoporte {
  q: string;
  categoria: string;
  /** YYYY-MM */
  mes: string;
  usuarioId: number | null;
}

/** Answer of POST /api/atenciones/import-csv: rows stored and "Línea N: ..." messages (null when none) */
export interface ResultadoImportacionSoporte {
  registros_insertados: number;
  errores: string[] | null;
}

/** GET /api/atenciones/pagina: one page, the total and the months the user's scope has rows in */
export interface PaginaAtencionesSoporte {
  items: AtencionSoporte[];
  total: number;
  pagina: number;
  por_pagina: number;
  /** YYYY-MM, newest first (ignores the other filters, feeds the month filter) */
  meses: string[];
}

/** Query of GET /api/atenciones/pagina: only the filters in use */
export function parametrosPaginaSoporte(f: FiltroAtencionesSoporte, pagina: number, porPagina: number): Record<string, string | number> {
  const params: Record<string, string | number> = { pagina, por_pagina: porPagina };
  const q = f.q.trim();
  if (q) params['q'] = q;
  if (f.categoria) params['categoria'] = f.categoria;
  if (f.mes) params['mes'] = f.mes;
  if (f.usuarioId) params['usuario_id'] = f.usuarioId;
  return params;
}

/** Same lists as the Django screens (backend `CATEGORIAS_VALIDAS`) */
export const CATEGORIAS_SOPORTE = [
  'Audio/Video', 'Cuentas/Accesos', 'Hardware', 'Impresión', 'Otros', 'Redes/Conectividad', 'Sistemas académicos', 'Software',
] as const;
export const MEDIOS_SOPORTE = ['Interno', 'Presencial', 'WhatsApp', 'E-ticket'] as const;
export const SOLICITANTES_SOPORTE = ['ADM', 'BEC', 'DOC', 'EST'] as const;

/**
 * Soporte attentions (old Soporte table, not `horarios.atenciones`). The backend
 * decides visibility: Jefe or dashboard users see everyone's and may filter by
 * technician; the rest only see their own. Only the owner edits or deletes.
 */
@Injectable({ providedIn: 'root' })
export class SoporteService {
  private readonly api = inject(ApiRaizService);

  /** One page of the list, filtered and counted by the API (newest first) */
  paginaAtenciones(filtro: FiltroAtencionesSoporte, pagina: number, porPagina: number): Promise<PaginaAtencionesSoporte> {
    return this.api.get<PaginaAtencionesSoporte>('/atenciones/pagina', parametrosPaginaSoporte(filtro, pagina, porPagina));
  }

  actualizarAtencion(id: number, cambios: CambiosAtencionSoporte): Promise<void> {
    return this.api.put<void>(`/atenciones/${id}`, cambios);
  }

  /** The 10 most recent attentions the user can see (Django "Atenciones recientes") */
  recientes(): Promise<AtencionSoporte[]> {
    return this.api.get<AtencionSoporte[]>('/atenciones', { limit: 10 });
  }

  /** All rows in one transaction: either every row is stored or none */
  registrarLote(atenciones: NuevaAtencionSoporte[]): Promise<{ registros_insertados: number }> {
    return this.api.post<{ registros_insertados: number }>('/atenciones/batch', { atenciones });
  }

  /** Open tickets, most urgent first; `todos` needs soporte_gestion ver */
  pendientes(asignado: 'me' | 'todos' = 'me'): Promise<AtencionSoporte[]> {
    return this.api.get<AtencionSoporte[]>('/atenciones/pendientes', { asignado });
  }

  /**
   * Closes a pending ticket (assignee, creator or soporte_gestion editar). `insumos` (needs
   * inventario editar) are consumed in the same transaction: not enough stock -> 409, nothing closes.
   */
  resolver(id: number, solucion: string, insumos: readonly { insumo_id: number; cantidad: number }[] = [], guiaId: number | null = null): Promise<AtencionSoporte> {
    const body: { solucion: string; insumos?: readonly { insumo_id: number; cantidad: number }[]; guia_id?: number } = { solucion };
    if (insumos.length) body.insumos = insumos;
    // "Guía aplicada" (optional): left out when none was chosen, so the ticket keeps its own
    if (guiaId !== null) body.guia_id = guiaId;
    return this.api.post<AtencionSoporte>(`/atenciones/${id}/resolver`, body);
  }

  /** Sends a pending ticket escalated from a lab back to that lab (same people as `resolver`) */
  devolver(id: number, motivo: string): Promise<{ lab_atencion_id: number; estado: 'pendiente' }> {
    return this.api.post<{ lab_atencion_id: number; estado: 'pendiente' }>(`/atenciones/${id}/devolver`, { motivo });
  }

  /** Reassigns a pending ticket; null leaves it unassigned (soporte_gestion editar) */
  asignar(id: number, asignadoAId: number | null): Promise<AtencionSoporte> {
    return this.api.patch<AtencionSoporte>(`/atenciones/${id}/asignar`, { asignado_a_id: asignadoAId });
  }

  /** Changes only the área (dependencia and sector follow it); soporte_gestion editar */
  reclasificar(id: number, areaId: number): Promise<void> {
    return this.api.patch<void>(`/atenciones/${id}/jerarquia`, { area_id: areaId });
  }

  /**
   * Imports a legacy CSV (POST /atenciones/import-csv, soporte_atenciones editar). No dry run:
   * every valid row is stored at once; rejected rows come back as "Línea N: ..." strings.
   */
  importarCsv(archivo: File): Promise<ResultadoImportacionSoporte> {
    const form = new FormData();
    form.append('file', archivo);
    return this.api.postForm<ResultadoImportacionSoporte>('/atenciones/import-csv', form);
  }

  eliminarAtencion(id: number): Promise<void> {
    return this.api.delete(`/atenciones/${id}`);
  }

  arbol(): Promise<ArbolJerarquia> {
    return this.api.get<ArbolJerarquia>('/jerarquia/arbol');
  }

  /** Without `incluirInactivos` the backend returns only active Técnicos and Jefes */
  usuarios(incluirInactivos = false): Promise<UsuarioSoporte[]> {
    return this.api.get<UsuarioSoporte[]>('/usuarios', incluirInactivos ? { incluir_inactivos: true } : undefined);
  }
}
