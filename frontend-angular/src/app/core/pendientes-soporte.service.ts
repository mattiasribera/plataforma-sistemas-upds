import { inject, Injectable, signal } from '@angular/core';
import { ApiRaizService } from './api.service';
import { AuthService } from './auth.service';
import { alcanza } from './permisos';

/** Shortest gap between two automatic reads of the badge (navigation, tab focus) */
export const REFRESCO_MINIMO_MS = 30_000;

/** Whether the badge reads the API now: the first time, when forced, or after the gap */
export function debeRefrescar(ultimo: number | null, ahora: number, forzar: boolean): boolean {
  return forzar || ultimo === null || ahora - ultimo >= REFRESCO_MINIMO_MS;
}

/**
 * Count of my open Soporte tickets for the sidebar badge ("Pendientes"). No polling: the layout
 * calls `refrescar()` on navigation and when the tab becomes visible (throttled), and the
 * screens that create, resolve or reassign tickets call `refrescar(true)` or `fijar(n)`.
 */
@Injectable({ providedIn: 'root' })
export class PendientesSoporteService {
  private readonly api = inject(ApiRaizService);
  private readonly auth = inject(AuthService);

  /** Null until read, or when the session cannot see Soporte tickets */
  readonly mias = signal<number | null>(null);
  private ultimo: number | null = null;

  async refrescar(forzar = false, ahora = Date.now()): Promise<void> {
    if (!alcanza(this.auth.perfil()?.permisos, 'soporte_atenciones')) {
      this.mias.set(null);
      return;
    }
    if (!debeRefrescar(this.ultimo, ahora, forzar)) return;
    this.ultimo = ahora;
    try {
      const lista = await this.api.get<unknown[]>('/atenciones/pendientes', { asignado: 'me' });
      this.mias.set(lista.length);
    } catch {
      // The badge is a hint: keep the last count, the next navigation tries again
    }
  }

  /** The Pendientes page already holds my list: no extra request */
  fijar(cantidad: number): void {
    this.mias.set(cantidad);
    this.ultimo = Date.now();
  }
}
