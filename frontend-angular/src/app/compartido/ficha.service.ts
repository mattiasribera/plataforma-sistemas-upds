import { Injectable, inject } from '@angular/core';
import { ApiRaizService, ApiService } from '../core/api.service';
import { FichaPcService } from '../core/ficha-pc.service';
import { UsuarioPresencia } from '../core/inicio-soporte.service';
import { FichaPc, Perfil } from '../core/modelos';
import { EstadoLaboratorio } from '../paginas/laboratorios/semaforo-laboratorio';
import { cacheVigente } from './ficha';

/**
 * Data of the hover cards, read from existing endpoints only and kept for 60 s:
 * Soporte users with today's presence (`GET /api/usuarios`), perfiles
 * (`GET /asignacion/auxiliares`), the lab board (`GET /asignacion/tablero-laboratorios`)
 * and a PC's ficha (`GET /asignacion/ambiente-pcs/{id}/ficha`, last 3 events).
 * Lists are shared, so hovering ten names reads each list once. A failed read is
 * not cached.
 */
@Injectable({ providedIn: 'root' })
export class FichasService {
  private readonly api = inject(ApiService);
  private readonly apiRaiz = inject(ApiRaizService);
  private readonly fichaPc = inject(FichaPcService);
  private readonly cache = new Map<string, { en: number; promesa: Promise<unknown> }>();

  async tecnico(id: number): Promise<UsuarioPresencia | null> {
    const lista = await this.leer('usuarios', () => this.apiRaiz.get<UsuarioPresencia[]>('/usuarios'));
    return lista.find((u) => u.id === Number(id)) ?? null;
  }

  async auxiliar(id: string): Promise<Perfil | null> {
    const lista = await this.leer('perfiles', () => this.api.get<Perfil[]>('/auxiliares'));
    return lista.find((p) => p.id === id) ?? null;
  }

  async laboratorio(id: number): Promise<EstadoLaboratorio | null> {
    const lista = await this.leer('tablero', () => this.api.get<EstadoLaboratorio[]>('/tablero-laboratorios'));
    return lista.find((l) => l.ambiente_id === Number(id)) ?? null;
  }

  pc(id: number): Promise<FichaPc> {
    return this.leer(`pc:${id}`, () => this.fichaPc.ficha(Number(id), [], 1, 3));
  }

  private leer<T>(clave: string, cargar: () => Promise<T>): Promise<T> {
    const ahora = Date.now();
    const guardado = this.cache.get(clave);
    if (guardado && cacheVigente(guardado.en, ahora)) return guardado.promesa as Promise<T>;
    const promesa = cargar();
    this.cache.set(clave, { en: ahora, promesa });
    promesa.catch(() => {
      if (this.cache.get(clave)?.promesa === promesa) this.cache.delete(clave);
    });
    return promesa;
  }
}
