import { inject, Injectable } from '@angular/core';
import { ApiService } from './api.service';
import type { Pagina } from './inventario.service';

export type TipoInsumo = 'toner' | 'cable' | 'repuesto' | 'periferico' | 'otro';
export type UnidadInsumo = 'unidad' | 'metro' | 'rollo' | 'caja' | 'paquete';
export type TipoMovimiento = 'entrada' | 'salida' | 'ajuste';

/** Consumable or spare part (`horarios.v_insumos_stock`, migration 0051) */
export interface Insumo {
  id: number;
  codigo: string;
  nombre: string;
  tipo: TipoInsumo;
  unidad: UnidadInsumo;
  stock_minimo: number;
  compatible_con: string | null;
  notas: string | null;
  activo: boolean;
  created_at: string;
  updated_at: string;
  /** Entradas − salidas + ajustes (signed) */
  stock: number;
  /** Active, with a mínimo, and below it */
  bajo_minimo: boolean;
  /** Only in `ver()`: the latest movements */
  movimientos?: MovimientoInsumo[];
}

/** Body of create (every field) and update (only the changed ones) */
export type InsumoDatos = Pick<Insumo, 'codigo' | 'nombre' | 'tipo' | 'unidad' | 'stock_minimo' | 'compatible_con' | 'notas' | 'activo'>;

/** One row of the ledger (immutable: a correction is an ajuste) */
export interface MovimientoInsumo {
  id: number;
  insumo_id: number;
  insumo_codigo: string;
  insumo_nombre: string;
  unidad: UnidadInsumo;
  tipo_movimiento: TipoMovimiento;
  /** entrada/salida > 0; ajuste signed */
  cantidad: number;
  /** Signed effect on the stock */
  delta: number;
  area_id: number | null;
  area_nombre: string | null;
  activo_id: number | null;
  activo_codigo: string | null;
  atencion_id: number | null;
  motivo: string | null;
  referencia: string | null;
  usuario_id: number | null;
  por: string | null;
  created_at: string;
}

export interface MovimientoDatos {
  tipo_movimiento: TipoMovimiento;
  cantidad: number;
  area_id?: number;
  activo_id?: number;
  motivo?: string;
  referencia?: string;
}

export interface ResultadoMovimiento {
  movimiento: MovimientoInsumo;
  stock: number;
  bajo_minimo: boolean;
}

/** Light insumo for pickers (Soporte resolve) */
export interface OpcionInsumo {
  id: number;
  codigo: string;
  nombre: string;
  tipo: TipoInsumo;
  unidad: UnidadInsumo;
  stock: number;
  stock_minimo: number;
}

/** Optional filters of one insumo's ledger (`GET /insumos/{id}/movimientos`); dates are La Paz days */
export interface FiltroHistorialInsumo {
  tipo?: TipoMovimiento | null;
  desde?: string | null;
  hasta?: string | null;
}

export interface InsumosBajoMinimo {
  conteo: number;
  items: OpcionInsumo[];
}

/** Insumos stock and ledger (module `inventario`: Jefe and Técnicos by default) */
@Injectable({ providedIn: 'root' })
export class InsumosService {
  private readonly api = inject(ApiService);

  listar(params: Record<string, string | number>): Promise<Pagina<Insumo>> {
    return this.api.get<Pagina<Insumo>>('/insumos', params);
  }

  ver(id: number): Promise<Insumo> {
    return this.api.get<Insumo>(`/insumos/${id}`);
  }

  crear(datos: InsumoDatos): Promise<Insumo> {
    return this.api.post<Insumo>('/insumos', datos);
  }

  actualizar(id: number, cambios: Partial<InsumoDatos>): Promise<Insumo> {
    return this.api.patch<Insumo>(`/insumos/${id}`, cambios);
  }

  eliminar(id: number): Promise<void> {
    return this.api.delete(`/insumos/${id}`);
  }

  movimientos(id: number, pagina = 1, porPagina = 20, filtro: FiltroHistorialInsumo = {}): Promise<Pagina<MovimientoInsumo>> {
    const params: Record<string, string | number> = { pagina, por_pagina: porPagina };
    if (filtro.tipo) params['tipo'] = filtro.tipo;
    if (filtro.desde) params['desde'] = filtro.desde;
    if (filtro.hasta) params['hasta'] = filtro.hasta;
    return this.api.get<Pagina<MovimientoInsumo>>(`/insumos/${id}/movimientos`, params);
  }

  /** Ledger of every insumo, newest first (`parametrosMovimientos` builds the query) */
  movimientosGlobales(params: Record<string, string | number>): Promise<Pagina<MovimientoInsumo>> {
    return this.api.get<Pagina<MovimientoInsumo>>('/insumos/movimientos', params);
  }

  registrarMovimiento(id: number, datos: MovimientoDatos): Promise<ResultadoMovimiento> {
    return this.api.post<ResultadoMovimiento>(`/insumos/${id}/movimientos`, datos);
  }

  opciones(texto = '', limite = 200): Promise<OpcionInsumo[]> {
    const params: Record<string, string | number> = { limite };
    if (texto.trim()) params['texto'] = texto.trim();
    return this.api.get<OpcionInsumo[]>('/insumos/opciones', params);
  }

  bajoMinimo(): Promise<InsumosBajoMinimo> {
    return this.api.get<InsumosBajoMinimo>('/insumos/bajo-minimo');
  }
}
