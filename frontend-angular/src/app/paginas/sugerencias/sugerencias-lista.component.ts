import { Component, input, output } from '@angular/core';
import { EstadoVacioComponent } from '../../compartido/estado-vacio.component';
import { EstadoChipComponent } from '../../compartido/estado-chip.component';
import { FechaPipe } from '../../compartido/fecha.pipe';
import { EstadoCierreSugerencia, Sugerencia } from '../../core/sugerencias.service';

/** State change a manager asks for on one suggestion */
export interface CambioEstadoSugerencia {
  id: number;
  estado: EstadoCierreSugerencia;
}

/**
 * "Últimas sugerencias" (presentational): author, date, state and text, newest first, in one surface.
 * With `puedeGestionar` (sugerencias editar) each row offers the closing states it is not in yet.
 */
@Component({
  selector: 'app-sugerencias-lista',
  imports: [EstadoVacioComponent, EstadoChipComponent, FechaPipe],
  template: `
    @if (sugerencias().length) {
      <ul class="superficie-lista divide-y divide-borde">
        @for (s of sugerencias(); track s.id) {
          <li class="py-3 first:pt-4">
            <p class="flex flex-wrap items-center gap-2 text-sm">
              <strong class="font-semibold">{{ s.autor }}</strong>
              <span class="font-mono text-xs text-texto-3">{{ s.fecha | fecha: 'fechaHora' }}</span>
              <app-estado-chip [estado]="s.estado" />
              @if (puedeGestionar()) {
                <span class="ml-auto flex gap-1">
                  @if (s.estado !== 'revisada') {
                    <button type="button" class="btn-secundario btn-sm" [disabled]="ocupada() === s.id"
                            (click)="cambiarEstado.emit({ id: s.id, estado: 'revisada' })">Marcar revisada</button>
                  }
                  @if (s.estado !== 'descartada') {
                    <button type="button" class="btn-secundario btn-sm" [disabled]="ocupada() === s.id"
                            (click)="cambiarEstado.emit({ id: s.id, estado: 'descartada' })">Descartar</button>
                  }
                </span>
              }
            </p>
            <p class="mt-1 whitespace-pre-line text-sm text-texto-2">{{ s.texto }}</p>
          </li>
        }
      </ul>
    } @else {
      <app-estado-vacio class="tarjeta" icono="sugerencia" [titulo]="vacio()" descripcion="Escribe la primera en el formulario." />
    }
  `,
})
export class SugerenciasListaComponent {
  readonly sugerencias = input<Sugerencia[]>([]);
  /** sugerencias editar: show the revisada / descartada actions */
  readonly puedeGestionar = input(false);
  /** Id of the suggestion whose state is being saved (its buttons are disabled) */
  readonly ocupada = input<number | null>(null);
  readonly vacio = input('Todavía no hay sugerencias');
  readonly cambiarEstado = output<CambioEstadoSugerencia>();
}
