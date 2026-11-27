import { inject, Injectable } from '@angular/core';
import { ApiService } from './api.service';
import { EstadoSuplencia, Suplencia, SuplenciaNueva } from './suplencias';

/** Suplencias (module mi_turno for one's own; equipo editar to resolve and see all) */
@Injectable({ providedIn: 'root' })
export class SuplenciasService {
  private readonly api = inject(ApiService);

  listar(filtro: { estado?: EstadoSuplencia; desde?: string; todas?: boolean } = {}): Promise<Suplencia[]> {
    const params: Record<string, string | boolean> = {};
    if (filtro.estado) params['estado'] = filtro.estado;
    if (filtro.desde) params['desde'] = filtro.desde;
    if (filtro.todas) params['todas'] = true;
    return this.api.get<Suplencia[]>('/suplencias', params);
  }

  crear(s: SuplenciaNueva): Promise<Suplencia> {
    return this.api.post<Suplencia>('/suplencias', s);
  }

  aprobar(id: number, nota: string | null = null): Promise<Suplencia> {
    return this.api.post<Suplencia>(`/suplencias/${id}/aprobar`, { nota });
  }

  rechazar(id: number, nota: string | null = null): Promise<Suplencia> {
    return this.api.post<Suplencia>(`/suplencias/${id}/rechazar`, { nota });
  }

  cancelar(id: number): Promise<Suplencia> {
    return this.api.post<Suplencia>(`/suplencias/${id}/cancelar`);
  }
}
