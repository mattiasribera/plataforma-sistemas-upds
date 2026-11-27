import { Component, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { BuscadorComponent, OpcionBuscador } from '../../compartido/buscador.component';
import { Ambiente } from '../../core/modelos';
import { BorradorPlan } from './mantenimiento';

/** Create/edit form of a preventive maintenance plan (presentational) */
@Component({
  selector: 'app-plan-form',
  imports: [FormsModule, BuscadorComponent],
  template: `
    @let b = borrador();
    <form id="form-plan" class="space-y-3" (ngSubmit)="guardar.emit()">
      @if (b.objetivo === 'laboratorio') {
        <div>
          <label class="etiqueta" for="p-lab">Laboratorio *</label>
          <select id="p-lab" class="campo min-h-11" [(ngModel)]="b.ambiente_id" name="ambiente" required>
            <option [ngValue]="null" disabled>Elige un laboratorio</option>
            @for (l of laboratorios(); track l.id) { <option [ngValue]="l.id">{{ l.codigo }}@if (l.nombre) { · {{ l.nombre }} }</option> }
          </select>
        </div>
      } @else {
        <div>
          <span class="etiqueta" id="p-activo">Activo *</span>
          <app-buscador role="group" aria-labelledby="p-activo" [opciones]="activos()" [(valor)]="b.activo_id"
                        placeholder="Busca por código, marca o modelo" />
        </div>
      }
      <div>
        <label class="etiqueta" for="p-titulo">Qué se hace *</label>
        <input id="p-titulo" class="campo" maxlength="120" required [(ngModel)]="b.titulo" name="titulo"
               placeholder="Ej: Limpieza interna de equipos, revisión de tóner">
      </div>
      <div class="grid gap-3 sm:grid-cols-2">
        <div>
          <label class="etiqueta" for="p-frecuencia">Cada cuántos días *</label>
          <input id="p-frecuencia" class="campo" type="number" min="1" max="730" step="1" inputmode="numeric" required
                 [(ngModel)]="b.frecuencia_dias" name="frecuencia" aria-describedby="p-frecuencia-ayuda">
          <p id="p-frecuencia-ayuda" class="mt-1 text-[13px] text-texto-3">Ej: 30 al mes, 90 al trimestre, 180 al semestre.</p>
        </div>
        <label class="toque flex items-center gap-2 self-start pt-7 text-sm">
          <input type="checkbox" class="h-5 w-5 accent-marca-600" [(ngModel)]="b.activo" name="activo"> Plan activo (avisa cuando vence)
        </label>
      </div>
      <div>
        <label class="etiqueta" for="p-descripcion">Detalle</label>
        <textarea id="p-descripcion" class="campo" rows="3" maxlength="500" [(ngModel)]="b.descripcion" name="descripcion"
                  placeholder="Pasos, materiales o a quién avisar"></textarea>
      </div>
    </form>
  `,
})
export class PlanFormComponent {
  readonly borrador = input.required<BorradorPlan>();
  readonly laboratorios = input<Ambiente[]>([]);
  /** Office assets for the picker (`/activos/opciones`) */
  readonly activos = input<OpcionBuscador[]>([]);
  readonly guardar = output<void>();
}
