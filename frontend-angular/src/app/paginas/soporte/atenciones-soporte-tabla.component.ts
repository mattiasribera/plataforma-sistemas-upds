import { Component, computed, input, output } from '@angular/core';
import { ResaltarDirective } from '../../compartido/resaltar.directive';
import { EstadoChipComponent } from '../../compartido/estado-chip.component';
import { FechaPipe } from '../../compartido/fecha.pipe';
import { IconoComponent } from '../../compartido/icono.component';
import { DIAS_SEMANA, deIso, hoyIso, sumarDias } from '../../core/fechas';
import { AtencionSoporte } from '../../core/soporte.service';
import { colorCategoria, ICONO_CATEGORIA } from './catalogo-atencion';
import { etiquetaPendiente } from './pendientes-soporte';

/** One day of the page: its heading and its rows, newest first like the API */
interface DiaAtenciones {
  fecha: string;
  titulo: string;
  atenciones: AtencionSoporte[];
}

/**
 * Listado de atenciones de Soporte (presentacional), agrupado por día: cada fila cuenta la
 * atención (ícono de la categoría, área, "qué pasó → cómo se resolvió", técnico, hora y
 * estado) y se toca entera para abrir su ticket (el ojo lo indica).
 */
@Component({
  selector: 'app-atenciones-soporte-tabla',
  imports: [ResaltarDirective, EstadoChipComponent, FechaPipe, IconoComponent],
  template: `
    @for (dia of dias(); track dia.fecha) {
      <section class="mb-4" [attr.aria-labelledby]="'dia-' + dia.fecha">
        <h2 class="mx-0.5 mb-1.5 flex items-baseline gap-2 font-titulo text-xs font-extrabold tracking-wide text-texto-2 uppercase" [id]="'dia-' + dia.fecha">
          {{ dia.titulo }}
          <span class="font-texto text-xs font-normal tracking-normal text-texto-3 normal-case">· {{ dia.atenciones.length }} {{ dia.atenciones.length === 1 ? 'atención' : 'atenciones' }}</span>
        </h2>
        <ul class="tarjeta m-0 list-none divide-y divide-borde overflow-hidden p-0">
          @for (a of dia.atenciones; track a.id) {
            <li class="transition-colors hover:bg-superficie-2" appResaltar="atenciones-soporte" [resaltarId]="a.id">
              <button type="button" class="group flex w-full min-w-0 items-center gap-3 py-2.5 pr-3 pl-3 text-left sm:pl-4 xl:grid xl:grid-cols-[34px_minmax(0,1fr)_auto_minmax(0,11rem)_auto_auto] xl:gap-4"
                      (click)="ver.emit(a)" [attr.aria-label]="'Abrir ticket: ' + a.area_solicitante + ', ' + a.categoria + ', ' + (a.created_at | fecha: 'hora')">
                <span [class]="'grid h-[34px] w-[34px] shrink-0 place-items-center rounded-[10px] ' + colorCategoria(a.categoria)" aria-hidden="true">
                  <app-icono [nombre]="icono(a.categoria)" [tamano]="17" />
                </span>
                <span class="min-w-0 flex-1">
                  <span class="flex items-baseline gap-2">
                    <b class="truncate text-sm font-bold text-texto">{{ a.area_nombre || a.area_solicitante }}</b>
                    @if (a.grupo_padre_nombre || a.grupo_nombre) {
                      <small class="hidden truncate text-xs text-texto-3 sm:inline">{{ a.grupo_padre_nombre || a.grupo_nombre }}</small>
                    }
                  </span>
                  <span class="block truncate text-[13px] text-texto-2">
                    {{ a.descripcion }}
                    @if (a.estado === 'pendiente') {
                      <span class="hidden xl:inline"><span class="mx-1 text-texto-3" aria-hidden="true">→</span><span class="text-atencion-texto">sin solución todavía</span></span>
                    } @else if (a.solucion) {
                      <span class="hidden xl:inline"><span class="mx-1 text-texto-3" aria-hidden="true">→</span><span class="text-ok-texto">{{ a.solucion }}</span></span>
                    }
                  </span>
                  <!-- Phone: time, técnico and state under the text -->
                  <span class="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-texto-3 xl:hidden">
                    @if (a.estado === 'pendiente') { <app-estado-chip estado="pendiente" [etiqueta]="pendiente(a)" /> }
                    @if (a.fuera_de_turno) { <app-estado-chip estado="fuera_de_turno" /> }
                    <span>{{ corto(a.usuario_nombre) }}</span>·<span class="font-mono font-semibold">{{ a.created_at | fecha: 'hora' }}</span>
                  </span>
                </span>
                <span class="hidden items-center justify-end gap-1.5 xl:flex">
                  @if (a.estado === 'pendiente') { <app-estado-chip estado="pendiente" [etiqueta]="pendiente(a)" /> }
                  @if (a.fuera_de_turno) { <app-estado-chip estado="fuera_de_turno" /> }
                </span>
                <span class="hidden min-w-0 items-center gap-2 text-[13px] text-texto-2 xl:flex">
                  <span class="grid h-[26px] w-[26px] shrink-0 place-items-center rounded-full bg-superficie-3 font-titulo text-[10px] font-bold" aria-hidden="true">{{ iniciales(a.usuario_nombre) }}</span>
                  <span class="truncate">{{ a.usuario_nombre }}</span>
                </span>
                <span class="hidden font-mono text-xs font-semibold text-texto-3 xl:inline">{{ a.created_at | fecha: 'hora' }}</span>
                <span class="grid h-9 w-9 shrink-0 place-items-center rounded-full text-texto-3 group-hover:bg-acento-suave group-hover:text-acento-texto" title="Ver detalle" aria-hidden="true">
                  <app-icono nombre="ver" [tamano]="18" />
                </span>
              </button>
            </li>
          }
        </ul>
      </section>
    } @empty {
      <p class="tarjeta p-4 text-sm text-texto-3">Sin registros.</p>
    }
  `,
})
export class AtencionesSoporteTablaComponent {
  readonly atenciones = input.required<AtencionSoporte[]>();
  /** Opens the ticket (where a pending one is also resolved) */
  readonly ver = output<AtencionSoporte>();

  protected readonly pendiente = etiquetaPendiente;
  protected readonly colorCategoria = colorCategoria;

  /** The page's rows by registration day, in the API order */
  protected readonly dias = computed<DiaAtenciones[]>(() => {
    const dias: DiaAtenciones[] = [];
    for (const a of this.atenciones()) {
      const ultimo = dias.at(-1);
      if (ultimo?.fecha === a.fecha_registro) ultimo.atenciones.push(a);
      else dias.push({ fecha: a.fecha_registro, titulo: tituloDia(a.fecha_registro), atenciones: [a] });
    }
    return dias;
  });

  protected icono(categoria: string): string {
    return ICONO_CATEGORIA[categoria] ?? 'masAcciones';
  }

  protected iniciales(nombre: string): string {
    return palabras(nombre).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
  }

  /** "Ana Carolina A." on the phone line */
  protected corto(nombre: string): string {
    const p = palabras(nombre);
    return p.length > 2 ? `${p[0]} ${p[1]} ${p[2][0]}.` : p.length === 2 ? `${p[0]} ${p[1][0]}.` : (p[0] ?? '');
  }
}

function palabras(nombre: string): string[] {
  return (nombre ?? '').trim().split(/\s+/).filter(Boolean);
}

/** "Hoy", "Ayer", "Jueves 15/10" (with the year when it is not this one) */
export function tituloDia(fecha: string, hoy = hoyIso()): string {
  if (fecha === hoy) return 'Hoy';
  if (fecha === sumarDias(hoy, -1)) return 'Ayer';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha ?? '')) return fecha ?? '';
  const d = deIso(fecha);
  const dia = DIAS_SEMANA[d.getDay() === 0 ? 7 : d.getDay()];
  const [anio, mes, num] = fecha.split('-');
  return `${dia} ${num}/${mes}${anio === hoy.slice(0, 4) ? '' : '/' + anio}`;
}
