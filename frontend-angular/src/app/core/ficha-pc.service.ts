import { Injectable, inject } from '@angular/core';
import { ApiService } from './api.service';
import { FichaPc, TipoEventoPc } from './modelos';

/** Ficha de PC: the PC, its software and its paginated timeline in one call */
@Injectable({ providedIn: 'root' })
export class FichaPcService {
  private readonly api = inject(ApiService);

  ficha(pcId: number, tipos: readonly TipoEventoPc[], pagina: number, porPagina = 20): Promise<FichaPc> {
    const params: Record<string, string | number | readonly string[]> = { pagina, por_pagina: porPagina };
    if (tipos.length) params['tipo'] = tipos;
    return this.api.get<FichaPc>(`/ambiente-pcs/${pcId}/ficha`, params);
  }
}
