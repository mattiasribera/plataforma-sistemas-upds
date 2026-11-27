import { inject, Injectable } from '@angular/core';
import { ApiService } from './api.service';

export type TipoActivo = 'pc' | 'laptop' | 'impresora' | 'multifuncional' | 'proyector' | 'monitor' | 'red' | 'ups' | 'otro';
export type EstadoActivo = 'operativo' | 'mantenimiento' | 'en_deposito' | 'baja';

/** Office asset (`horarios.activos`, migration 0050) */
export interface Activo {
  id: number;
  codigo_activo: string;
  tipo: TipoActivo;
  marca: string | null;
  modelo: string | null;
  numero_serie: string | null;
  area_id: number;
  area_nombre: string;
  area_codigo: string;
  responsable: string | null;
  ubicacion: string | null;
  estado: EstadoActivo;
  fecha_compra: string | null;
  garantia_hasta: string | null;
  ip: string | null;
  mac: string | null;
  notas: string | null;
  created_at: string;
  updated_at: string;
  /** Only in `ver()` and the answers of the writes */
  ruta_area?: string[];
  total_atenciones?: number;
  total_vencimientos?: number;
}

/** Body of create (every field) and update (only the changed ones) */
export type ActivoDatos = Pick<Activo,
  'codigo_activo' | 'tipo' | 'marca' | 'modelo' | 'numero_serie' | 'area_id' | 'responsable' | 'ubicacion' | 'estado'
  | 'fecha_compra' | 'garantia_hasta' | 'ip' | 'mac' | 'notas'>;

export interface Pagina<T> {
  items: T[];
  total: number;
  pagina: number;
  por_pagina: number;
}

/** Short asset for pickers (ticket and warranty forms) */
export interface OpcionActivo {
  id: number;
  codigo_activo: string;
  tipo: TipoActivo;
  marca: string | null;
  modelo: string | null;
  numero_serie: string | null;
  estado: EstadoActivo;
  area_id: number;
  area_nombre: string;
}

/**
 * One event of the asset timeline: a history row (`historial`: alta / estado / area /
 * responsable), a linked Soporte ticket (`atencion`), a linked expiration (`vencimiento`) or a
 * movement of an insumo used on the asset (`insumo`, migration 0051).
 */
export interface EventoActivo {
  /** mantenimiento: a registro of one of its preventive plans (migration 0057; titulo = plan, detalle = notas) */
  tipo: 'historial' | 'atencion' | 'vencimiento' | 'insumo' | 'mantenimiento';
  id: number;
  en: string;
  /** historial: campo; atencion: categoría; vencimiento: its tipo */
  subtipo: string;
  titulo: string | null;
  detalle: string | null;
  /** historial: origen; atencion: estado; vencimiento: urgency bucket or `archivado` */
  estado: string | null;
  /** historial: readable values (área names resolved) */
  anterior: string | null;
  nuevo: string | null;
  por: string | null;
  /** atencion: fecha de registro; vencimiento: fecha de vencimiento */
  fecha: string | null;
  /** insumo: the movement motivo (raw history values otherwise) */
  valor_anterior?: string | null;
  /** insumo: id of the linked Soporte ticket, as text */
  valor_nuevo?: string | null;
  /** historial: the acta that moved the asset (migration 0052), null otherwise */
  acta_id?: number | null;
  acta_numero?: string | null;
  origen_acta?: 'acta_emision' | 'acta_anulacion' | 'acta_devolucion' | null;
}

export interface FilaImportacion {
  fila: number;
  codigo_activo: string;
  estado: 'ok' | 'error';
  errores: string[];
}

export interface ReporteImportacion {
  total: number;
  validas: number;
  con_errores: number;
  importados: number;
  filas: FilaImportacion[];
}

/** Office assets inventory (module `inventario`: Jefe and Técnicos by default) */
@Injectable({ providedIn: 'root' })
export class InventarioService {
  private readonly api = inject(ApiService);

  listar(params: Record<string, string | number>): Promise<Pagina<Activo>> {
    return this.api.get<Pagina<Activo>>('/activos', params);
  }

  /** `areaId` keeps only the assets of that área */
  opciones(texto = '', limite = 200, areaId: number | null = null): Promise<OpcionActivo[]> {
    const params: Record<string, string | number> = { limite };
    if (texto.trim()) params['texto'] = texto.trim();
    if (areaId !== null) params['area_id'] = areaId;
    return this.api.get<OpcionActivo[]>('/activos/opciones', params);
  }

  ver(id: number): Promise<Activo> {
    return this.api.get<Activo>(`/activos/${id}`);
  }

  historial(id: number, pagina = 1, porPagina = 30): Promise<Pagina<EventoActivo>> {
    return this.api.get<Pagina<EventoActivo>>(`/activos/${id}/historial`, { pagina, por_pagina: porPagina });
  }

  crear(datos: ActivoDatos): Promise<Activo> {
    return this.api.post<Activo>('/activos', datos);
  }

  actualizar(id: number, cambios: Partial<ActivoDatos>): Promise<Activo> {
    return this.api.patch<Activo>(`/activos/${id}`, cambios);
  }

  eliminar(id: number): Promise<void> {
    return this.api.delete(`/activos/${id}`);
  }

  plantilla(): Promise<Blob> {
    return this.api.getBlob('/activos/plantilla');
  }

  /** `dryRun`: validate only; otherwise import all-or-nothing (422 when a row fails) */
  async importar(archivo: File, dryRun: boolean): Promise<ReporteImportacion> {
    const form = new FormData();
    form.append('archivo', archivo);
    const r = await this.api.postForm<{ reporte: ReporteImportacion }>(`/activos/importar?dry_run=${dryRun}`, form);
    return r.reporte;
  }
}
