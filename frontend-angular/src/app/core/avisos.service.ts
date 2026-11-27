import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { ApiService } from './api.service';

export type TipoAviso =
  | 'atencion_urgente'
  | 'solicitud_baja'
  | 'cierre_pendiente'
  | 'vencimiento'
  | 'escalado_soporte'
  | 'devuelto_lab'
  | 'suplencia_solicitada'
  | 'suplencia_resuelta'
  /** An insumo fell below its stock mínimo (migration 0051) */
  | 'stock_bajo'
  /** A class started 15 min ago in a lab with the alert on and nobody opened it (migration 0055) */
  | 'lab_sin_apertura'
  /** A preventive maintenance plan is overdue (migration 0057) */
  | 'mantenimiento_vencido'
  /** An unknown Google account signed in and waits as Invitado (migration 0059) */
  | 'cuenta_en_espera';

/** An in-app alert of the session user (written by DB triggers) */
export interface Aviso {
  id: number;
  tipo: TipoAviso;
  titulo: string;
  /** App path to open (e.g. `/atenciones?lab=3`) */
  enlace: string | null;
  leido: boolean;
  creado_en: string;
}

/** Poll period of the unread count; paused while the tab is hidden */
export const SONDEO_AVISOS_MS = 30_000;

/**
 * In-app alerts: the unread count is polled every 30 s while the tab is
 * visible (and right away when it becomes visible again). No Web Push (needs
 * HTTPS and the domain) and no `/ws`.
 */
@Injectable({ providedIn: 'root' })
export class AvisosService {
  private readonly api = inject(ApiService);

  readonly noLeidos = signal(0);
  /** Whether the count was read at least once (before that, 0 means "unknown") */
  readonly leido = signal(false);
  private temporizador: ReturnType<typeof setInterval> | null = null;

  /** Starts polling for the lifetime of `destroyRef` (the layout) */
  iniciar(destroyRef: DestroyRef): void {
    if (this.temporizador) return;
    const alVolver = () => {
      if (document.visibilityState === 'visible') void this.refrescar();
    };
    document.addEventListener('visibilitychange', alVolver);
    this.temporizador = setInterval(() => {
      if (document.visibilityState === 'visible') void this.refrescar();
    }, SONDEO_AVISOS_MS);
    void this.refrescar();
    destroyRef.onDestroy(() => {
      document.removeEventListener('visibilitychange', alVolver);
      if (this.temporizador) clearInterval(this.temporizador);
      this.temporizador = null;
    });
  }

  /** Reads the unread count; a failed poll keeps the last value */
  async refrescar(): Promise<void> {
    try {
      this.noLeidos.set((await this.api.get<{ no_leidos: number }>('/avisos/conteo')).no_leidos);
      this.leido.set(true);
    } catch {
      // Offline or session expired (the interceptor handles 401): try again next time
    }
  }

  listar(): Promise<Aviso[]> {
    return this.api.get<Aviso[]>('/avisos', { limite: 30 });
  }

  async marcarLeido(id: number): Promise<void> {
    await this.api.post(`/avisos/${id}/leido`);
    await this.refrescar();
  }

  async leerTodos(): Promise<void> {
    await this.api.post('/avisos/leer-todos');
    this.noLeidos.set(0);
  }
}
