import { inject, Injectable } from '@angular/core';
import { ApiService } from './api.service';
import type { EstadoActivo, Pagina, TipoActivo } from './inventario.service';
import type { UnidadInsumo } from './insumos.service';

export type EstadoActa = 'borrador' | 'emitida' | 'anulada';
export type TipoFirma = 'dibujada' | 'foto';
/** entrega: to an área; devolucion: assets returned (to a deposit) or written off (migration 0054) */
export type TipoActa = 'entrega' | 'devolucion';
/** State of a returned asset after the devolución */
export type EstadoDestino = 'en_deposito' | 'baja';

/** One line of an acta: an asset (cantidad 1) or an insumo amount */
export interface ItemActa {
  id: number;
  activo_id: number | null;
  insumo_id: number | null;
  cantidad: number;
  /** Filled on emit (assets): what the asset had before the acta */
  area_anterior_id: number | null;
  area_anterior_nombre: string | null;
  responsable_anterior: string | null;
  ubicacion_anterior: string | null;
  /** Snapshot on emit (0054) */
  estado_anterior?: EstadoActivo | null;
  /** Devolución asset lines only */
  estado_destino?: EstadoDestino | null;
  /** Salida created on emit (insumos) */
  movimiento_id: number | null;
  codigo_activo: string | null;
  activo_tipo: TipoActivo | null;
  marca: string | null;
  modelo: string | null;
  numero_serie: string | null;
  activo_estado: EstadoActivo | null;
  insumo_codigo: string | null;
  insumo_nombre: string | null;
  unidad: UnidadInsumo | null;
  /** Current stock of the insumo */
  stock: number | null;
  insumo_activo: boolean | null;
}

/** Acta de entrega (`horarios.actas`, migration 0052) */
export interface Acta {
  id: number;
  tipo: TipoActa;
  /** ACTA-YYYY-NNN, null while it is a borrador */
  numero: string | null;
  anio: number | null;
  area_id: number;
  area_nombre: string;
  area_codigo: string;
  receptor_nombre: string;
  receptor_ci: string | null;
  receptor_cargo: string | null;
  ubicacion_destino: string | null;
  emisor_id: number;
  emisor_nombre: string;
  observaciones: string | null;
  estado: EstadoActa;
  emitida_en: string | null;
  emitida_por: number | null;
  emitida_por_nombre: string | null;
  anulada_en: string | null;
  anulada_por: number | null;
  anulada_por_nombre: string | null;
  motivo_anulacion: string | null;
  firma_tipo: TipoFirma | null;
  tiene_firma: boolean;
  created_at: string;
  updated_at: string;
  total_items: number;
  /** Only in `ver()` and the answers of the writes */
  ruta_area?: string[];
  items?: ItemActa[];
}

/** Line of the create/update body */
export interface ItemActaDatos {
  activo_id?: number;
  insumo_id?: number;
  cantidad: number;
  estado_destino?: EstadoDestino;
}

export interface ActaDatos {
  /** Only on create: the tipo cannot change afterwards */
  tipo?: TipoActa;
  area_id: number;
  receptor_nombre: string;
  receptor_ci: string | null;
  receptor_cargo: string | null;
  ubicacion_destino: string | null;
  observaciones: string | null;
  items: ItemActaDatos[];
}

/** Asset option of the picker, with the open borrador holding it (if any) */
export interface OpcionActivoActa {
  id: number;
  codigo_activo: string;
  tipo: TipoActivo;
  marca: string | null;
  modelo: string | null;
  numero_serie: string | null;
  estado: EstadoActivo;
  area_nombre: string;
  acta_borrador_id: number | null;
}

/** Actas de entrega (module `actas`: Jefe and Técnicos by default; annul: Jefe only) */
@Injectable({ providedIn: 'root' })
export class ActasService {
  private readonly api = inject(ApiService);

  listar(params: Record<string, string | number>): Promise<Pagina<Acta>> {
    return this.api.get<Pagina<Acta>>('/actas', params);
  }

  ver(id: number): Promise<Acta> {
    return this.api.get<Acta>(`/actas/${id}`);
  }

  crear(datos: ActaDatos): Promise<Acta> {
    return this.api.post<Acta>('/actas', datos);
  }

  actualizar(id: number, datos: Partial<ActaDatos>): Promise<Acta> {
    return this.api.patch<Acta>(`/actas/${id}`, datos);
  }

  eliminar(id: number): Promise<void> {
    return this.api.delete(`/actas/${id}`);
  }

  emitir(id: number): Promise<Acta> {
    return this.api.post<Acta>(`/actas/${id}/emitir`);
  }

  anular(id: number, motivo: string): Promise<Acta> {
    return this.api.post<Acta>(`/actas/${id}/anular`, { motivo });
  }

  /** The printable acta, fetched with the token (an <iframe> cannot send it) */
  pdf(id: number): Promise<Blob> {
    return this.api.getBlob(`/actas/${id}/pdf`);
  }

  firma(id: number): Promise<Blob> {
    return this.api.getBlob(`/actas/${id}/firma`);
  }

  subirFirma(id: number, tipo: TipoFirma, imagen: Blob, nombre: string): Promise<Acta> {
    const form = new FormData();
    form.append('tipo', tipo);
    form.append('archivo', new File([imagen], nombre, { type: imagen.type }));
    return this.api.postForm<Acta>(`/actas/${id}/firma`, form);
  }

  opcionesActivos(texto = '', limite = 500): Promise<OpcionActivoActa[]> {
    const params: Record<string, string | number> = { limite };
    if (texto.trim()) params['texto'] = texto.trim();
    return this.api.get<OpcionActivoActa[]>('/activos/opciones', params);
  }
}
