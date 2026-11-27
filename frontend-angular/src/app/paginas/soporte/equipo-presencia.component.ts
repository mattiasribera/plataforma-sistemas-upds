import { Component, computed, input } from '@angular/core';
import { FichaDirective } from '../../compartido/ficha.directive';
import { EstadoPresencia, ETIQUETAS_PRESENCIA, ORDEN_PRESENCIA, PresenciaEquipo } from '../../core/inicio-soporte.service';
import { IconoComponent } from '../../compartido/icono.component';
import { EstadoChipComponent } from '../../compartido/estado-chip.component';

/** Summary card of each state: same hues as its chip (estado-chip), an icon and the empty text */
const RESUMEN_PRESENCIA: Record<EstadoPresencia, { icono: string; icono_clase: string; borde: string; vacio: string }> = {
  disponible: { icono: 'ok', icono_clase: 'bg-ok-fondo text-ok-texto', borde: 'border-l-ok-punto', vacio: 'Nadie libre ahora' },
  ocupado: { icono: 'mantenimiento', icono_clase: 'bg-atencion-fondo text-atencion-texto', borde: 'border-l-atencion-punto', vacio: 'Nadie atendiendo' },
  extraturno: { icono: 'hora', icono_clase: 'bg-orange-100 text-orange-800', borde: 'border-l-orange-600', vacio: 'Todos en su horario' },
  ausente: { icono: 'salir', icono_clase: 'bg-superficie-3 text-texto-2', borde: 'border-l-texto-3', vacio: 'Nadie ausente' },
};

/** Up to two first names, then "y N más" */
function listaCorta(nombres: readonly string[]): string {
  if (nombres.length <= 2) return nombres.join(' y ');
  return `${nombres.slice(0, 2).join(', ')} y ${nombres.length - 2} más`;
}

/**
 * "El equipo ahora" (presentational): how many technicians are in each state
 * and one card per person with role, today's shift, attentions and entry time.
 * `compacto` renders the same data as one line of counts and a dense list.
 */
@Component({
  selector: 'app-equipo-presencia',
  imports: [EstadoChipComponent, FichaDirective, IconoComponent],
  template: `
    @if (compacto()) {
      <p class="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-texto-2">
        @for (e of orden; track e) {
          <span><b class="font-mono text-texto">{{ presencia()?.conteo?.[e] ?? 0 }}</b> {{ etiquetas[e].toLowerCase() }}</span>
        }
      </p>
      @if (presencia()?.tecnicos?.length) {
        <ul class="m-0 grid list-none gap-x-6 gap-y-0.5 p-0 sm:grid-cols-2 xl:grid-cols-3">
          @for (t of presencia()!.tecnicos; track t.id) {
            <li class="flex min-w-0 items-center gap-3 border-b border-borde py-2 last:border-b-0">
              <span class="min-w-0 flex-1">
                <span class="block truncate text-sm font-medium text-texto"><span appFicha="tecnico" [fichaId]="t.id" [fichaNombre]="t.display_name">{{ t.display_name }}</span></span>
                <span class="block truncate text-xs text-texto-3">{{ t.role }}{{ t.horario_hoy ? ' · ' + t.horario_hoy : '' }}{{ t.entra_a_las ? ' · entra ' + t.entra_a_las : '' }}</span>
              </span>
              <app-estado-chip class="shrink-0" [estado]="t.estado_actual" />
            </li>
          }
        </ul>
      } @else {
        <p class="text-sm text-texto-3">No hay técnicos activos.</p>
      }
    } @else {
    <div class="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
      @for (e of orden; track e) {
        @let cantidad = presencia()?.conteo?.[e] ?? 0;
        <div [class]="'tarjeta min-w-0 border-l-4 px-3.5 py-3 ' + resumen[e].borde + (cantidad ? '' : ' opacity-70')">
          <div class="flex items-center justify-between gap-2">
            <span [class]="'grid h-8 w-8 shrink-0 place-items-center rounded-full ' + resumen[e].icono_clase" aria-hidden="true">
              <app-icono [nombre]="resumen[e].icono" [tamano]="16" />
            </span>
            <b [class]="'font-mono text-2xl leading-none ' + (cantidad ? 'text-texto' : 'text-texto-3')">{{ cantidad }}</b>
          </div>
          <p class="mt-2 mb-0 truncate text-sm font-semibold text-texto">{{ etiquetas[e] }}</p>
          <p class="m-0 truncate text-xs text-texto-3" [title]="nombres()[e]">{{ nombres()[e] || resumen[e].vacio }}</p>
        </div>
      }
    </div>
    @if (presencia()?.tecnicos?.length) {
      <div class="grid grid-cols-1 gap-2 md:grid-cols-2">
        @for (t of presencia()!.tecnicos; track t.id) {
          <div class="tarjeta flex min-w-0 items-center justify-between gap-3 px-3 py-2">
            <div class="min-w-0">
              <p class="truncate font-medium text-texto"><span appFicha="tecnico" [fichaId]="t.id" [fichaNombre]="t.display_name">{{ t.display_name }}</span></p>
              <p class="truncate text-xs text-texto-3">
                {{ t.role }}{{ t.horario_hoy ? ' · ' + t.horario_hoy : '' }} · {{ t.atenciones_hoy }} hoy{{ t.entra_a_las ? ' · entra ' + t.entra_a_las : '' }}
              </p>
            </div>
            <app-estado-chip class="shrink-0" [estado]="t.estado_actual" />
          </div>
        }
      </div>
    } @else {
      <p class="text-sm text-texto-3">No hay técnicos activos.</p>
    }
    }
  `,
})
export class EquipoPresenciaComponent {
  readonly presencia = input<PresenciaEquipo | null>(null);
  /** Dense list for the Centro de control: counts in one line, one row per person */
  readonly compacto = input(false);

  protected readonly orden = ORDEN_PRESENCIA;
  protected readonly etiquetas = ETIQUETAS_PRESENCIA;
  protected readonly resumen = RESUMEN_PRESENCIA;

  /** First names in each state ("Ana, Sally y 2 más"), the detail line of each summary card */
  protected readonly nombres = computed(() => {
    const tecnicos = this.presencia()?.tecnicos ?? [];
    const primero = (nombre: string) => nombre.split(' ')[0];
    // A repeated first name keeps the next word too ("Diseño Jefe", "Diseño Técnico")
    const repetidos = new Set(tecnicos.map((t) => primero(t.display_name)).filter((n, i, todos) => todos.indexOf(n) !== i));
    const por: Record<EstadoPresencia, string[]> = { disponible: [], ocupado: [], extraturno: [], ausente: [] };
    for (const t of tecnicos) {
      const nombre = repetidos.has(primero(t.display_name)) ? t.display_name.split(' ').slice(0, 2).join(' ') : primero(t.display_name);
      por[t.estado_actual as EstadoPresencia]?.push(nombre);
    }
    return Object.fromEntries(ORDEN_PRESENCIA.map((e) => [e, listaCorta(por[e])])) as Record<EstadoPresencia, string>;
  });
}
