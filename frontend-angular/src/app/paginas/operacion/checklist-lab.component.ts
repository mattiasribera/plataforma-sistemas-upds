import { Component, input, model } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IconoComponent } from '../../compartido/icono.component';
import { ChecklistItem } from '../../core/checklist.service';

/** Answer being filled in: null until the user picks Bien / Problema */
export interface RespuestaForm {
  ok: boolean | null;
  nota: string;
}

/** Points still unanswered */
export function faltantes(items: ChecklistItem[], respuestas: Record<number, RespuestaForm>): number {
  return items.filter((i) => respuestas[i.id]?.ok == null).length;
}

/**
 * Guided open/close checklist of a lab ticket (presentational): one row per
 * point with two big buttons, Bien / Problema; a problem asks for a short note.
 */
@Component({
  selector: 'app-checklist-lab',
  imports: [FormsModule, IconoComponent],
  host: { class: 'block' },
  template: `
    <fieldset>
      <legend class="etiqueta">Checklist *</legend>
      <ul class="space-y-2">
        @for (item of items(); track item.id) {
          @let r = respuestas()[item.id];
          <li class="rounded-lg border px-3 py-2" [class]="r?.ok === false ? 'border-red-300 bg-red-50' : 'border-slate-200'">
            <div class="flex flex-wrap items-center gap-2">
              <div class="min-w-0 flex-1">
                <p class="text-sm font-medium text-slate-800">{{ item.texto }}</p>
                @if (item.ayuda) { <p class="text-xs text-slate-600">{{ item.ayuda }}</p> }
              </div>
              <div class="flex gap-1.5" role="group" [attr.aria-label]="item.texto">
                <button type="button" class="inline-flex min-h-11 items-center gap-1 rounded-md border px-3 text-sm font-medium transition"
                        [class]="r?.ok === true ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-slate-300 text-slate-700 hover:bg-slate-100'"
                        [attr.aria-pressed]="r?.ok === true" (click)="marcar(item.id, true)">
                  <app-icono nombre="check" [tamano]="16" /> Bien
                </button>
                <button type="button" class="inline-flex min-h-11 items-center gap-1 rounded-md border px-3 text-sm font-medium transition"
                        [class]="r?.ok === false ? 'border-red-600 bg-red-600 text-white' : 'border-slate-300 text-slate-700 hover:bg-slate-100'"
                        [attr.aria-pressed]="r?.ok === false" (click)="marcar(item.id, false)">
                  <app-icono nombre="alerta" [tamano]="16" /> Problema
                </button>
              </div>
            </div>
            @if (r?.ok === false) {
              <label class="sr-only" [for]="'nota-' + item.id">Qué pasa con {{ item.texto }}</label>
              <input class="campo mt-2" [id]="'nota-' + item.id" maxlength="300" placeholder="¿Qué pasa? Ej: el proyector no enciende"
                     [ngModel]="r.nota" (ngModelChange)="anotar(item.id, $event)" [name]="'nota-' + item.id">
            }
          </li>
        } @empty {
          <li class="text-sm text-slate-600">No hay puntos configurados para este checklist.</li>
        }
      </ul>
    </fieldset>
  `,
})
export class ChecklistLabComponent {
  readonly items = input<ChecklistItem[]>([]);
  readonly respuestas = model<Record<number, RespuestaForm>>({});

  protected marcar(id: number, ok: boolean): void {
    const actual = this.respuestas()[id];
    this.respuestas.set({ ...this.respuestas(), [id]: { ok, nota: ok ? '' : actual?.nota ?? '' } });
  }

  protected anotar(id: number, nota: string): void {
    this.respuestas.set({ ...this.respuestas(), [id]: { ok: false, nota } });
  }
}
