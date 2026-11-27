import { Component, input } from '@angular/core';
import { fechaLarga } from '../../core/fechas';
import { TurnoCodigo } from '../../core/modelos';

const NOMBRE_TURNO: Record<TurnoCodigo, string> = { M: 'Mañana', MD: 'Mediodía', T: 'Tarde', N: 'Noche' };

/** One upcoming Saturday of the viewer, with that date's hours and teammates */
export interface MiSabado {
  fecha: string;
  turno: TurnoCodigo;
  /** 'HH:MM – HH:MM' */
  horario: string;
  /** Others on the same Saturday ('' when alone) */
  companeros: string;
  nota: string | null;
}

/**
 * "Mis sábados" (presentational), from upstream 6e6ddeb: the Saturdays the
 * viewer is in the plan from today on, the closest first. The page builds the
 * list from the Saturday planner (GET /sabados).
 */
@Component({
  selector: 'app-mis-sabados',
  template: `
    <div class="space-y-2">
      @for (s of sabados(); track s.fecha) {
        <article class="tarjeta flex flex-wrap items-center gap-3 border-l-4 p-3"
                 [class]="s.fecha === hoy() ? 'border-l-emerald-500' : 'border-l-indigo-500'">
          <div class="min-w-0 flex-1">
            <p class="font-semibold"><span class="capitalize">{{ fechaLarga(s.fecha) }}</span>
              @if (s.fecha === hoy()) { <span class="chip ml-1 bg-emerald-100 text-emerald-700">Hoy</span> }
            </p>
            <p class="text-sm text-slate-600">{{ nombreTurno[s.turno] }} · {{ s.horario }}</p>
            @if (s.companeros) { <p class="text-xs text-slate-500">Con {{ s.companeros }}</p> }
            @if (s.nota) { <p class="text-xs text-slate-500">{{ s.nota }}</p> }
          </div>
        </article>
      } @empty {
        <p class="tarjeta py-6 text-center text-sm text-slate-500">No tienes sábados asignados próximamente.</p>
      }
    </div>
  `,
})
export class MisSabadosComponent {
  readonly sabados = input.required<MiSabado[]>();
  readonly hoy = input.required<string>();

  protected readonly nombreTurno = NOMBRE_TURNO;
  protected readonly fechaLarga = fechaLarga;
}
