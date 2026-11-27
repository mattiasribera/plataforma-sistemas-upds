import { Component, input } from '@angular/core';
import { IconoComponent } from '../../compartido/icono.component';
import { ResumenChecklist } from '../../core/modelos';

/**
 * Open/close checklist summary of a cierre de turno (presentational): per lab,
 * how many points were fine and which ones had a problem, with the note.
 */
@Component({
  selector: 'app-resumen-checklist',
  imports: [IconoComponent],
  host: { class: 'block' },
  template: `
    @if (checklists().length) {
      <div class="mt-2 rounded-md bg-slate-50 px-3 py-2 text-sm">
        <p class="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
          <app-icono nombre="cierre" [tamano]="14" /> Checklist de laboratorios
        </p>
        <ul class="space-y-1">
          @for (c of checklists(); track c.id) {
            <li>
              <span class="font-medium">{{ c.tipo === 'apertura' ? 'Apertura' : 'Cierre' }} {{ c.codigo ?? '—' }}</span>
              <span class="text-slate-600"> · {{ c.ok }} bien</span>
              @if (c.problemas.length) {
                <span class="font-medium text-red-700"> · {{ c.problemas.length }} con problema</span>
                <ul class="ml-4 list-disc text-slate-700">
                  @for (p of c.problemas; track $index) {
                    <li>{{ p.texto }}@if (p.nota) { — {{ p.nota }} }@if (p.atencion_id) { <span class="text-slate-600"> (atención #{{ p.atencion_id }})</span> }</li>
                  }
                </ul>
              } @else {
                <span class="text-emerald-700"> · todo bien</span>
              }
              @if (c.autor) { <span class="text-xs text-slate-600"> · {{ c.autor }}</span> }
            </li>
          }
        </ul>
      </div>
    } @else if (mostrarVacio()) {
      <p class="mt-2 text-xs text-slate-600">Sin checklist de apertura o cierre en este turno.</p>
    }
  `,
})
export class ResumenChecklistComponent {
  readonly checklists = input<ResumenChecklist[]>([]);
  /** Say so when there is no checklist (validation view) */
  readonly mostrarVacio = input(false);
}
