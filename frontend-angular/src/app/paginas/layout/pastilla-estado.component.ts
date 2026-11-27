import { Component, computed, inject } from '@angular/core';
import { IconoComponent } from '../../compartido/icono.component';
import { etiquetaPresencia } from '../../core/inicio-soporte.service';
import { NotificacionesService } from '../../core/notificaciones.service';
import { EstadoOperacionesService } from './estado-operaciones.service';

/** Pill colours per presence state (DESIGN.md §9.2 tones: tinted background, never solid amber) */
const CLASES_ESTADO: Record<string, { pastilla: string; punto: string }> = {
  disponible: { pastilla: 'border-ok-punto/30 bg-ok-fondo text-ok-texto', punto: 'bg-ok-punto' },
  ocupado: { pastilla: 'border-atencion-punto/40 bg-atencion-fondo text-atencion-texto', punto: 'bg-atencion-punto' },
};
const CLASES_FUERA = { pastilla: 'border-borde bg-superficie-3 text-texto-2', punto: 'bg-texto-3' };

/**
 * "Mi estado" pill next to the avisos bell, on every page: one tap swaps
 * disponible ↔ ocupado. Off shift the backend computes the state, so the pill
 * is disabled and its tooltip says until when. Nothing changes the state by itself.
 */
@Component({
  selector: 'app-pastilla-estado',
  imports: [IconoComponent],
  host: { class: 'block' },
  template: `
    @if (estado.yo(); as yo) {
      <button type="button" class="inline-flex min-h-11 items-center gap-1.5 rounded-full border px-2 font-titulo text-[12.5px] font-semibold whitespace-nowrap transition-colors duration-(--mov-rapido) disabled:cursor-not-allowed lg:gap-2 lg:px-3 lg:pr-3.5 lg:text-[13px]"
              [class]="clases().pastilla" [class.opacity-70]="estado.cambiandoEstado()"
              [disabled]="!yo.puede_cambiar_estado || estado.cambiandoEstado()" [attr.aria-label]="etiquetaAccesible()" [title]="ayuda()"
              (click)="alternar()">
        <span class="h-2 w-2 shrink-0 rounded-full lg:h-2.5 lg:w-2.5" [class]="clases().punto" aria-hidden="true"></span>
        {{ etiqueta() }}
        @if (yo.puede_cambiar_estado) { <span class="hidden opacity-60 lg:inline-flex" aria-hidden="true"><app-icono nombre="ceder" [tamano]="14" /></span> }
      </button>
    }
  `,
})
export class PastillaEstadoComponent {
  protected readonly estado = inject(EstadoOperacionesService);
  private readonly notificaciones = inject(NotificacionesService);

  private readonly actual = computed(() => this.estado.yo()?.estado_actual ?? '');
  protected readonly etiqueta = computed(() => etiquetaPresencia(this.actual()));
  protected readonly clases = computed(() => CLASES_ESTADO[this.actual()] ?? CLASES_FUERA);
  private readonly siguiente = computed<'disponible' | 'ocupado'>(() => (this.actual() === 'disponible' ? 'ocupado' : 'disponible'));

  protected readonly ayuda = computed(() => {
    const yo = this.estado.yo();
    if (!yo) return '';
    if (yo.puede_cambiar_estado) return `Toca para ponerte ${this.siguiente()}`;
    if (yo.entra_a_las) return `Estás fuera de turno hasta las ${yo.entra_a_las}. Tu estado se calcula solo.`;
    return 'Ahora no estás en tu horario: tu estado se calcula solo.';
  });
  protected readonly etiquetaAccesible = computed(() => `Tu estado: ${this.etiqueta().toLowerCase()}. ${this.ayuda()}`);

  protected async alternar(): Promise<void> {
    const nuevo = this.siguiente();
    await this.estado.cambiarEstado(nuevo);
    if (this.estado.errorEstado()) this.notificaciones.error(this.estado.errorEstado(), 'No se pudo cambiar tu estado');
    else this.notificaciones.exito(`Ahora estás ${nuevo}`);
  }
}
