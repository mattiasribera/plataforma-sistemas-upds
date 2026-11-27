import { Component, input, output } from '@angular/core';
import { EstadoChipComponent } from '../../compartido/estado-chip.component';
import { IconoComponent } from '../../compartido/icono.component';
import { fechaLarga } from '../../core/fechas';
import { TurnoProgramado } from '../../core/modelos';

const NOMBRE_TURNO: Record<string, string> = { M: 'Mañana', MD: 'Mediodía', T: 'Tarde', N: 'Noche' };

/** Saved shift assignments of one start date (`desde`) */
export interface GrupoTurnos {
  desde: string;
  turnos: TurnoProgramado[];
  estado: 'vigente' | 'proxima' | 'anterior';
}

/**
 * Saved shift assignments grouped by start date (presentational), so a wrong
 * one can be deleted whole or one person at a time. The page owns the API calls
 * and the confirmation.
 */
@Component({
  selector: 'app-asignaciones-turno',
  imports: [EstadoChipComponent, IconoComponent],
  template: `
    <div class="space-y-2">
      @for (g of grupos(); track g.desde) {
        <article class="tarjeta p-3">
          <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p class="font-semibold">
              Desde el <span class="capitalize">{{ fechaLarga(g.desde) }}</span>
              <span class="ml-1"><app-estado-chip [estado]="g.estado" /></span>
              <span class="ml-1 text-xs font-normal text-slate-500">{{ g.turnos.length }} persona(s)</span>
            </p>
            <button class="btn-secundario btn-sm !border-red-200 !text-red-600" (click)="eliminarGrupo.emit(g)" [disabled]="guardando()">
              <app-icono nombre="eliminar" [tamano]="15" /> Eliminar toda la asignación
            </button>
          </div>
          <div class="flex flex-wrap gap-1.5">
            @for (t of g.turnos; track t.id) {
              <span class="chip gap-1 bg-slate-100 py-1 text-slate-700">
                {{ t.perfil?.nombre_completo || '¿?' }} · <b>{{ nombreTurno[t.turno] }}</b>
                <button class="ml-0.5 rounded-full p-0.5 text-red-600 hover:bg-red-100" (click)="eliminarTurno.emit(t)" [disabled]="guardando()"
                        [attr.aria-label]="'Quitar a ' + (t.perfil?.nombre_completo || 'esta persona') + ' de esta asignación'" title="Quitar solo a esta persona">
                  <app-icono nombre="eliminar" [tamano]="13" />
                </button>
              </span>
            }
          </div>
        </article>
      } @empty {
        <p class="tarjeta py-6 text-center text-sm text-slate-500">Aún no hay turnos asignados.</p>
      }
    </div>
  `,
})
export class AsignacionesTurnoComponent {
  readonly grupos = input.required<GrupoTurnos[]>();
  readonly guardando = input(false);
  readonly eliminarGrupo = output<GrupoTurnos>();
  readonly eliminarTurno = output<TurnoProgramado>();

  protected readonly nombreTurno = NOMBRE_TURNO;
  protected readonly fechaLarga = fechaLarga;
}

/** Groups saved shifts by start date, newest first; `vigente` = latest date already started */
export function agruparTurnos(programados: TurnoProgramado[], hoy: string): GrupoTurnos[] {
  const mapa = new Map<string, TurnoProgramado[]>();
  for (const t of programados) mapa.set(t.desde, [...(mapa.get(t.desde) ?? []), t]);
  const vigente = [...mapa.keys()].filter((d) => d <= hoy).sort().at(-1);
  return [...mapa].sort(([a], [b]) => b.localeCompare(a)).map(([desde, turnos]) => ({
    desde,
    turnos: [...turnos].sort((x, y) => (x.perfil?.nombre_completo ?? '').localeCompare(y.perfil?.nombre_completo ?? '', 'es')),
    estado: desde > hoy ? 'proxima' : desde === vigente ? 'vigente' : 'anterior',
  }));
}
