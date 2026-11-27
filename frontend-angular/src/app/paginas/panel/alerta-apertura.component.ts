import { Component, inject, input, signal } from '@angular/core';
import { CatalogosService } from '../../core/catalogos.service';
import { Ambiente } from '../../core/modelos';
import { NotificacionesService } from '../../core/notificaciones.service';

/**
 * Per-lab switch of the "lab without opening" alert (B1, migration 0055): 15 minutes after a
 * class, cesión or event starts without the apertura of its turno, the encargados and the staff
 * on shift get a bell aviso. Off by default; changing it needs `laboratorios` editar.
 */
@Component({
  selector: 'app-alerta-apertura',
  template: `
    <section class="tarjeta mt-4 p-4" aria-labelledby="alerta-apertura-titulo">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <h3 id="alerta-apertura-titulo" class="text-sm font-semibold text-texto">Avisar si no se abre el laboratorio</h3>
          <p id="alerta-apertura-ayuda" class="mt-1 text-[13px] text-texto-2">
            Si una clase, cesión o evento empezó hace 15 minutos y nadie registró la apertura de ese turno, el encargado y
            quien está de turno reciben un aviso en la campana. Viene apagado: actívalo solo en los laboratorios que lo necesiten.
          </p>
        </div>
        <button type="button" role="switch" class="toque-ampliado inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition disabled:cursor-not-allowed disabled:opacity-50"
                [class]="activa() ? 'bg-acento' : 'bg-borde-fuerte'" [attr.aria-checked]="activa()"
                aria-labelledby="alerta-apertura-titulo" aria-describedby="alerta-apertura-ayuda"
                [disabled]="!puedeEditar() || guardando()" (click)="alternar()">
          <span class="h-5 w-5 rounded-full bg-white shadow-sombra-1 transition" [class.translate-x-5]="activa()"></span>
        </button>
      </div>
    </section>
  `,
})
export class AlertaAperturaComponent {
  private readonly catalogos = inject(CatalogosService);
  private readonly notificaciones = inject(NotificacionesService);

  readonly ambiente = input<Ambiente | undefined>();
  readonly puedeEditar = input(false);
  protected readonly guardando = signal(false);

  protected activa(): boolean {
    return this.ambiente()?.alerta_sin_apertura === true;
  }

  protected async alternar(): Promise<void> {
    const ambiente = this.ambiente();
    if (!ambiente || this.guardando()) return;
    const activa = !this.activa();
    this.guardando.set(true);
    try {
      await this.catalogos.guardar('ambientes', { id: ambiente.id, alerta_sin_apertura: activa });
      this.notificaciones.exito(activa ? `Aviso de apertura activado en ${ambiente.codigo}.` : `Aviso de apertura apagado en ${ambiente.codigo}.`);
    } catch (e) {
      this.notificaciones.error(e, 'No se guardó el aviso de apertura');
    } finally {
      this.guardando.set(false);
    }
  }
}
