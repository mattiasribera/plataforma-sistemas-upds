import { inject, Injectable } from '@angular/core';
import { ApiRaizService } from './api.service';

/** Max length the backend accepts (`SugerenciaIn.texto`, max_length=1000) */
export const MAXIMO_SUGERENCIA = 1000;

/** One suggestion as GET/POST /api/sugerencias returns it (`SugerenciaOut`) */
export interface Sugerencia {
  id: number;
  usuario_id: number;
  autor: string;
  texto: string;
  /** pendiente | revisada | descartada */
  estado: string;
  /** ISO date-time */
  fecha: string;
}

/** States a suggestion can be closed with (`ESTADOS_VALIDOS` in the router) */
export type EstadoCierreSugerencia = 'revisada' | 'descartada';

/** State filter of the list; the API has no state filter, so it filters here */
export type FiltroSugerencias = 'todas' | 'pendiente' | EstadoCierreSugerencia;

/** Suggestions in the chosen state (all of them with `todas`), order kept */
export function filtrarSugerencias(sugerencias: readonly Sugerencia[], filtro: FiltroSugerencias): Sugerencia[] {
  return filtro === 'todas' ? [...sugerencias] : sugerencias.filter((s) => s.estado === filtro);
}

/**
 * Suggestion box (Django `sugerencias`): every logged-in user sends new ones
 * and reads their own; `sugerencias` editar reads all of them (the API
 * filters) and closes them as revisada or descartada.
 */
@Injectable({ providedIn: 'root' })
export class SugerenciasService {
  private readonly api = inject(ApiRaizService);

  listar(): Promise<Sugerencia[]> {
    return this.api.get<Sugerencia[]>('/sugerencias');
  }

  enviar(texto: string): Promise<Sugerencia> {
    return this.api.post<Sugerencia>('/sugerencias', { texto });
  }

  /** Marks a suggestion as revisada or descartada (`sugerencias` editar) */
  cambiarEstado(id: number, estado: EstadoCierreSugerencia): Promise<Sugerencia> {
    return this.api.patch<Sugerencia>(`/sugerencias/${id}`, { estado });
  }
}
