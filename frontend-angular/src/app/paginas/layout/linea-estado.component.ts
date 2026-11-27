import { Component, inject } from '@angular/core';
import { IconoComponent } from '../../compartido/icono.component';
import { EstadoOperacionesService } from './estado-operaciones.service';

const FECHA_LINEA = new Intl.DateTimeFormat('es', { weekday: 'long', day: 'numeric', month: 'long' });

/**
 * Desktop status line of Técnicos and Jefes (top bar): the time, today's date and my own horario for
 * today (Soporte schedule, not the labs turnos), read from `EstadoOperacionesService`. A part with no data is left out, never guessed.
 * Lab alerts are not shown here: they arrive at the avisos bell.
 */
@Component({
  selector: 'app-linea-estado',
  imports: [IconoComponent],
  host: { class: 'flex min-w-0 items-center gap-3 text-[13.5px] font-medium text-texto-2', role: 'region', 'aria-label': 'Hora y horario' },
  template: `
    <span class="font-mono text-base font-semibold text-texto" title="Hora de La Paz">{{ estado.hora() }}</span>
    <!-- Narrow desktops keep the time and the horario: the date is the first thing to go -->
    <span class="hidden min-w-0 truncate first-letter:uppercase xl:inline">{{ fecha() }}</span>
    @if (horario(); as h) {
      <span class="inline-flex min-w-0 items-center gap-1.5 rounded-full bg-superficie-3 px-2.5 py-1 text-[12.5px] whitespace-nowrap text-texto-2" [title]="'Tu horario de hoy: ' + h">
        <app-icono nombre="hora" [tamano]="14" class="shrink-0 text-texto-3" />
        <span class="hidden xl:inline">Tu horario</span> <span class="truncate font-mono text-texto-3">{{ h }}</span>
      </span>
    }
  `,
})
export class LineaEstadoComponent {
  protected readonly estado = inject(EstadoOperacionesService);

  /** "08:00–12:00 · 14:30–18:30" from the backend label "08:00-12:00 + 14:30-18:30"; none without a horario today */
  protected horario(): string {
    const label = this.estado.yo()?.horario_hoy;
    if (!label || label === 'Sin horario') return '';
    return label.replaceAll('-', '–').replaceAll(' + ', ' · ');
  }

  /** "jueves 22 de octubre": the year adds nothing in a live line */
  protected fecha(): string {
    const [a, m, d] = this.estado.fecha().split('-').map(Number);
    if (!a || !m || !d) return this.estado.fecha();
    return FECHA_LINEA.format(new Date(a, m - 1, d)).replace(',', '');
  }
}
