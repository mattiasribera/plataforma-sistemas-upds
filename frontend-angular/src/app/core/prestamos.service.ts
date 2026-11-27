import { inject, Injectable } from '@angular/core';
import { ApiService } from './api.service';
import { Prestamo, PrestamoNuevo } from './prestamos';

/** Loans of small items during a shift (module mi_turno: `ver` lists, `editar` lends and returns) */
@Injectable({ providedIn: 'root' })
export class PrestamosService {
  private readonly api = inject(ApiService);

  abiertos(): Promise<Prestamo[]> {
    return this.listar({ abiertos: true, ambienteId: null });
  }

  /** Loans newest first (API caps at 500): only the open ones or the whole history, optionally of one lab */
  listar(filtro: { abiertos: boolean; ambienteId: number | null }): Promise<Prestamo[]> {
    const params: Record<string, string | number | boolean> = {};
    if (filtro.abiertos) params['abiertos'] = true;
    if (filtro.ambienteId !== null) params['ambiente_id'] = filtro.ambienteId;
    return this.api.get<Prestamo[]>('/prestamos', params);
  }

  prestar(prestamo: PrestamoNuevo): Promise<Prestamo> {
    return this.api.post<Prestamo>('/prestamos', prestamo);
  }

  devolver(id: number): Promise<Prestamo> {
    return this.api.post<Prestamo>(`/prestamos/${id}/devolver`);
  }
}
