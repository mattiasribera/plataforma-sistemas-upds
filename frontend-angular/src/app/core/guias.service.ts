import { inject, Injectable } from '@angular/core';
import { ApiService } from './api.service';
import { CriterioSugeridas, parametrosSugeridas } from './guias-sugeridas';
import { TipoAtencion } from './modelos';

/** Category of a guide: the attention tipo it helps with */
export type CategoriaGuia = Exclude<TipoAtencion, 'cambio_estado'>;

export const CATEGORIAS_GUIA: { valor: CategoriaGuia; texto: string }[] = [
  { valor: 'docente', texto: 'Atención a docente' },
  { valor: 'programas', texto: 'Programas' },
  { valor: 'preventivo', texto: 'Mant. preventivo' },
  { valor: 'correctivo', texto: 'Mant. correctivo (fallas de PC)' },
  { valor: 'personal', texto: 'Atención personal' },
  { valor: 'apertura_lab', texto: 'Abrir laboratorio' },
  { valor: 'cierre_lab', texto: 'Cerrar laboratorio' },
];

/** A quick guide (`horarios.guias`) */
export interface Guia {
  id: number;
  titulo: string;
  problema: string;
  pasos: string[];
  categoria: CategoriaGuia;
  tags: string[];
  activo: boolean;
  autor: string | null;
  creado_en: string;
  actualizado_en: string;
  fotos: { id: number; orden: number }[];
  /** PC fallas (fallas_pc ids) the guide helps with (B3) */
  fallas_ids: number[];
  /** Soporte categories the guide helps with (B3) */
  categorias_soporte: string[];
}

export type GuiaDatos = Pick<Guia, 'titulo' | 'problema' | 'pasos' | 'categoria' | 'tags' | 'activo' | 'fallas_ids' | 'categorias_soporte'>;

/** A ranked suggestion (`GET /guias/sugeridas`); the whole guide is read when it opens */
export type GuiaSugerida = Pick<Guia, 'id' | 'titulo' | 'problema' | 'categoria' | 'fallas_ids' | 'categorias_soporte'> & { puntaje: number };

/** Quick guides for frequent problems (read: everyone; write: Jefe and Encargado) */
@Injectable({ providedIn: 'root' })
export class GuiasService {
  private readonly api = inject(ApiService);

  listar(filtro: { q?: string; categoria?: CategoriaGuia | null; activas?: boolean } = {}): Promise<Guia[]> {
    const params: Record<string, string | boolean> = { activas: filtro.activas ?? true };
    if (filtro.q?.trim()) params['q'] = filtro.q.trim();
    if (filtro.categoria) params['categoria'] = filtro.categoria;
    return this.api.get<Guia[]>('/guias', params);
  }

  /** Best active guides for a ticket being written; none without criteria */
  async sugeridas(criterio: CriterioSugeridas): Promise<GuiaSugerida[]> {
    const params = parametrosSugeridas(criterio);
    return params ? this.api.get<GuiaSugerida[]>('/guias/sugeridas', params) : [];
  }

  ver(id: number): Promise<Guia> {
    return this.api.get<Guia>(`/guias/${id}`);
  }

  crear(datos: GuiaDatos): Promise<Guia> {
    return this.api.post<Guia>('/guias', datos);
  }

  actualizar(id: number, datos: GuiaDatos): Promise<Guia> {
    return this.api.put<Guia>(`/guias/${id}`, datos);
  }

  eliminar(id: number): Promise<void> {
    return this.api.delete(`/guias/${id}`);
  }

  subirFoto(id: number, archivo: File): Promise<Guia> {
    const form = new FormData();
    form.append('foto', archivo);
    return this.api.postForm<Guia>(`/guias/${id}/fotos`, form);
  }

  eliminarFoto(id: number, fotoId: number): Promise<void> {
    return this.api.delete(`/guias/${id}/fotos/${fotoId}`);
  }

  /** Photo as an object URL (the endpoint needs the Bearer token); revoke it when done */
  async urlFoto(id: number, fotoId: number): Promise<string> {
    return URL.createObjectURL(await this.api.getBlob(`/guias/${id}/fotos/${fotoId}`));
  }
}
