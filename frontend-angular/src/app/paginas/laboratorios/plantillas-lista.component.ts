import { Component, input, output } from '@angular/core';
import { AccionFila } from '../../compartido/acciones-fila';
import { AccionesFilaComponent } from '../../compartido/acciones-fila.component';
import { PlantillaAtencion, TurnoCodigo } from '../../core/modelos';
import { TIPOS_TICKET, TURNOS_TICKET } from '../../core/tickets';

const NOMBRE_TURNO = Object.fromEntries(TURNOS_TICKET.map((t) => [t.valor, t.texto])) as Record<TurnoCodigo, string>;

/** Attention templates list (presentational): one surface, one row per template */
@Component({
  selector: 'app-plantillas-lista',
  imports: [AccionesFilaComponent],
  template: `
    @if (plantillas().length) {
      <ul class="superficie-lista divide-y divide-borde" aria-label="Plantillas de atención">
        @for (p of plantillas(); track p.id) {
          <li class="fila flex flex-wrap items-start gap-3 py-3 first:pt-4 sm:flex-nowrap" [class.opacity-60]="!p.activa">
            <div class="min-w-0 flex-1">
              <p class="font-semibold">{{ p.nombre }}
                @if (!p.activa) { <span class="chip ml-1 bg-superficie-3 text-texto-3">inactiva</span> }
              </p>
              <p class="mt-0.5 text-xs text-texto-3">{{ tipos[p.tipo].texto }}@if (p.turno) { · {{ nombreTurno[p.turno] }} }</p>
              @if (p.descripcion) { <p class="mt-1 text-sm text-texto-2">{{ p.descripcion }}</p> }
              @if (p.solucion) { <p class="mt-0.5 text-sm text-texto-3">→ {{ p.solucion }}</p> }
            </div>
            @if (puedeEditar()) {
              <app-acciones-fila [acciones]="acciones" [nombre]="p.nombre" (elegir)="$event === 'editar' ? editar.emit(p) : eliminar.emit(p)" />
            }
          </li>
        }
      </ul>
    } @else {
      <p class="superficie-lista py-8 text-center text-sm text-texto-3">Sin plantillas todavía.</p>
    }
  `,
})
export class PlantillasListaComponent {
  readonly plantillas = input.required<PlantillaAtencion[]>();
  readonly puedeEditar = input(false);
  readonly editar = output<PlantillaAtencion>();
  readonly eliminar = output<PlantillaAtencion>();

  protected readonly tipos = TIPOS_TICKET;
  protected readonly nombreTurno = NOMBRE_TURNO;
  protected readonly acciones: AccionFila[] = [
    { clave: 'editar', texto: 'Editar', icono: 'editar' },
    { clave: 'eliminar', texto: 'Eliminar', icono: 'eliminar', peligro: true },
  ];
}
