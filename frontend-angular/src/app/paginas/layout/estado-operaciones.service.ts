import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { environment } from '../../../environments/environment';
import { fechaActual, horaActual } from '../../core/fechas';
import { InicioSoporteService, UsuarioPresencia } from '../../core/inicio-soporte.service';

/** My presence is read again so the pill follows shift changes (and changes made elsewhere) */
const CADA_PRESENCIA_MS = 60_000;
/** Clock refresh: minutes are enough for "HH:MM" */
const CADA_RELOJ_MS = 15_000;

/**
 * Live status for the shell: clock and date (the Jefe's status line) and my Soporte
 * presence with today's horario (the status pill and the line). Only real data: presence
 * from `/usuarios/me`. Lab alerts go to the avisos bell, not here. Provided by the
 * layout; `iniciar()` / `iniciarPresencia()` poll until the layout is destroyed.
 */
@Injectable()
export class EstadoOperacionesService {
  private readonly inicio = inject(InicioSoporteService);
  private readonly destroyRef = inject(DestroyRef);

  readonly hora = signal(horaActual(environment.zonaHoraria));
  readonly fecha = signal(fechaActual(environment.zonaHoraria));
  /** My presence (null until read or when the read failed) */
  readonly yo = signal<UsuarioPresencia | null>(null);
  readonly cambiandoEstado = signal(false);
  readonly errorEstado = signal('');

  private iniciado = false;
  private presenciaIniciada = false;

  iniciar(): void {
    if (this.iniciado) return;
    this.iniciado = true;
    this.iniciarPresencia();
    const reloj = setInterval(() => {
      this.hora.set(horaActual(environment.zonaHoraria));
      this.fecha.set(fechaActual(environment.zonaHoraria));
    }, CADA_RELOJ_MS);
    this.destroyRef.onDestroy(() => {
      clearInterval(reloj);
    });
  }

  /** Only my presence (the Técnico's status pill): read now, then every minute */
  iniciarPresencia(): void {
    if (this.presenciaIniciada) return;
    this.presenciaIniciada = true;
    void this.leerYo();
    const presencia = setInterval(() => void this.leerYo(), CADA_PRESENCIA_MS);
    this.destroyRef.onDestroy(() => clearInterval(presencia));
  }

  /** Disponible / Ocupado; the backend refuses (403) outside the user's shift */
  async cambiarEstado(estado: 'disponible' | 'ocupado'): Promise<void> {
    this.cambiandoEstado.set(true);
    this.errorEstado.set('');
    try {
      await this.inicio.cambiarEstado(estado);
      await this.leerYo();
    } catch (e) {
      this.errorEstado.set(e instanceof Error ? e.message : String(e));
    } finally {
      this.cambiandoEstado.set(false);
    }
  }

  private async leerYo(): Promise<void> {
    try {
      this.yo.set(await this.inicio.miEstado());
    } catch {
      this.yo.set(null);
    }
  }
}
