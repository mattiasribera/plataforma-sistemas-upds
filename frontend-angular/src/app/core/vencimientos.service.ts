import { inject, Injectable } from '@angular/core';
import { ApiService } from './api.service';

export type TipoVencimiento = 'licencia' | 'certificado' | 'garantia' | 'contrato' | 'dominio' | 'otro';

export const TIPOS_VENCIMIENTO: { valor: TipoVencimiento; texto: string }[] = [
  { valor: 'licencia', texto: 'Licencia' },
  { valor: 'certificado', texto: 'Certificado' },
  { valor: 'garantia', texto: 'Garantía' },
  { valor: 'contrato', texto: 'Contrato' },
  { valor: 'dominio', texto: 'Dominio' },
  { valor: 'otro', texto: 'Otro' },
];

export const NOMBRE_TIPO = Object.fromEntries(TIPOS_VENCIMIENTO.map((t) => [t.valor, t.texto])) as Record<TipoVencimiento, string>;

/** One renewal of an item (history) */
export interface RenovacionVencimiento {
  id: number;
  fecha_anterior: string;
  fecha_nueva: string;
  costo: string | null;
  nota: string | null;
  renovado_por: string | null;
  renovado_en: string;
}

/** Something that expires (`horarios.vencimientos`) */
export interface Vencimiento {
  id: number;
  tipo: TipoVencimiento;
  nombre: string;
  proveedor: string | null;
  fecha_vencimiento: string;
  renovacion_automatica: boolean;
  /** Decimal as text from the API (`"1500.00"`), exact for money */
  costo: string | null;
  moneda: string;
  responsable_id: number | null;
  responsable: string | null;
  ambiente_id: number | null;
  ambiente: string | null;
  /** Office asset it covers (warranties), migration 0050 */
  activo_id: number | null;
  activo_codigo: string | null;
  notas: string | null;
  archivado: boolean;
  dias_restantes: number;
  total_renovaciones: number;
  /** Only in `ver()` and in the answers of the writes */
  renovaciones?: RenovacionVencimiento[];
}

export type VencimientoDatos = Pick<Vencimiento,
  'tipo' | 'nombre' | 'proveedor' | 'fecha_vencimiento' | 'renovacion_automatica' | 'moneda' | 'responsable_id' | 'ambiente_id' | 'activo_id'
  | 'notas'>
  & { costo: number | null };

export interface RenovacionDatos {
  fecha_nueva: string;
  costo: number | null;
  nota: string | null;
}

/** Summary for the Centro de control */
export interface ProximosVencimientos {
  conteo: { vencido: number; en_7: number; en_15: number; en_30: number };
  items: Vencimiento[];
}

/** Expirations tracking (module `vencimientos`: Jefe by default) */
@Injectable({ providedIn: 'root' })
export class VencimientosService {
  private readonly api = inject(ApiService);

  listar(filtro: { tipo?: TipoVencimiento | null; q?: string; archivados?: boolean } = {}): Promise<Vencimiento[]> {
    const params: Record<string, string> = { estado: filtro.archivados ? 'archivado' : 'activo' };
    if (filtro.tipo) params['tipo'] = filtro.tipo;
    if (filtro.q?.trim()) params['q'] = filtro.q.trim();
    return this.api.get<Vencimiento[]>('/vencimientos', params);
  }

  proximos(dias = 30, limite = 5): Promise<ProximosVencimientos> {
    return this.api.get<ProximosVencimientos>('/vencimientos/proximos', { dias, limite });
  }

  responsables(): Promise<{ id: number; nombre: string }[]> {
    return this.api.get('/vencimientos/responsables');
  }

  ver(id: number): Promise<Vencimiento> {
    return this.api.get<Vencimiento>(`/vencimientos/${id}`);
  }

  crear(datos: VencimientoDatos): Promise<Vencimiento> {
    return this.api.post<Vencimiento>('/vencimientos', datos);
  }

  actualizar(id: number, datos: VencimientoDatos): Promise<Vencimiento> {
    return this.api.put<Vencimiento>(`/vencimientos/${id}`, datos);
  }

  renovar(id: number, datos: RenovacionDatos): Promise<Vencimiento> {
    return this.api.post<Vencimiento>(`/vencimientos/${id}/renovar`, datos);
  }

  archivar(id: number, archivado: boolean): Promise<Vencimiento> {
    return this.api.post<Vencimiento>(`/vencimientos/${id}/${archivado ? 'archivar' : 'desarchivar'}`);
  }

  eliminar(id: number): Promise<void> {
    return this.api.delete(`/vencimientos/${id}`);
  }
}
