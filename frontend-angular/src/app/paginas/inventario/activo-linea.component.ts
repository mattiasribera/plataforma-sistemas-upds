import { Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { EstadoChipComponent, EstiloEstado } from '../../compartido/estado-chip.component';
import { EstadoVacioComponent } from '../../compartido/estado-vacio.component';
import { FechaPipe } from '../../compartido/fecha.pipe';
import { IconoComponent } from '../../compartido/icono.component';
import { EventoActivo } from '../../core/inventario.service';
import { actaEvento, textoEvento } from './inventario';

const ICONOS: Record<EventoActivo['tipo'], string> = {
  historial: 'historial', atencion: 'soporte', vencimiento: 'vencimiento', insumo: 'insumo', mantenimiento: 'preventivo',
};

/** Chip of a linked ticket or expiration (history rows carry no chip) */
const ESTADOS_EVENTO: Record<string, EstiloEstado> = {
  resuelta: { etiqueta: 'Resuelta', tono: 'exito' },
  pendiente: { etiqueta: 'Pendiente', tono: 'aviso' },
  vencido: { etiqueta: 'Vencido', tono: 'error' },
  en_7: { etiqueta: 'En 7 días', tono: 'error' },
  en_15: { etiqueta: 'En 15 días', tono: 'aviso' },
  en_30: { etiqueta: 'En 30 días', tono: 'info' },
  mas_adelante: { etiqueta: 'Vigente', tono: 'exito' },
  archivado: { etiqueta: 'Archivado', tono: 'neutro' },
};

/**
 * Timeline of an office asset (presentational, same look as the PC ficha): history rows
 * (alta, estado, área, responsable; a link to the acta that moved it), linked Soporte tickets, linked expirations and the insumos used
 * on it, newest first.
 */
@Component({
  selector: 'app-activo-linea',
  imports: [EstadoChipComponent, EstadoVacioComponent, FechaPipe, IconoComponent, RouterLink],
  template: `
    <section aria-labelledby="al-titulo">
      <h2 id="al-titulo" class="mb-2 text-sm font-semibold uppercase tracking-wide text-texto-3">Historial</h2>
      @if (cargando() && !items().length) {
        <p class="p-6 text-center text-sm text-texto-3">Cargando historial…</p>
      } @else {
        <ol class="relative space-y-2 border-l border-borde pl-4">
          @for (e of items(); track e.tipo + e.id) {
            @let t = texto(e);
            <li class="tarjeta relative p-3">
              <span class="absolute top-4 -left-[1.4rem] flex h-5 w-5 items-center justify-center rounded-full bg-acento-suave text-acento-texto ring-2 ring-superficie">
                <app-icono [nombre]="icono(e)" [tamano]="12" />
              </span>
              <div class="flex flex-wrap items-baseline justify-between gap-2">
                <p class="text-sm font-semibold text-texto">{{ t.titulo }}</p>
                <time class="text-xs text-texto-3" [attr.datetime]="e.en">{{ e.en | fecha: 'fechaHora' }}</time>
              </div>
              @if ((e.tipo === 'atencion' || e.tipo === 'vencimiento') && e.estado) {
                <div class="mt-1"><app-estado-chip [estado]="e.estado" [mapa]="estados" /></div>
              }
              @if (acta(e); as a) {
                <a class="toque-ampliado mt-1 inline-flex items-center gap-1.5 rounded-full bg-acento-suave px-2.5 py-0.5 text-xs font-medium text-acento-texto hover:underline"
                   [routerLink]="a.ruta">
                  <app-icono nombre="acta" [tamano]="12" /> {{ a.etiqueta }}
                </a>
              }
              @if (t.detalle) { <p class="mt-1 text-sm text-texto-2">{{ t.detalle }}</p> }
              @if (e.por) { <p class="mt-1 text-xs text-texto-3">{{ e.por }}</p> }
            </li>
          } @empty {
            <app-estado-vacio titulo="Este activo aún no tiene historial"
                              descripcion="Aquí aparecerán sus cambios de estado, área y responsable, sus atenciones y sus vencimientos." />
          }
        </ol>
        @if (paginas() > 1) {
          <nav class="mt-3 flex flex-wrap items-center justify-between gap-2" aria-label="Páginas del historial">
            <button type="button" class="btn-secundario min-h-11" [disabled]="pagina() <= 1 || cargando()" (click)="paginaChange.emit(pagina() - 1)">
              <app-icono nombre="anterior" [tamano]="16" /> Más recientes
            </button>
            <span class="text-sm text-texto-2">Página {{ pagina() }} de {{ paginas() }} · {{ total() }} eventos</span>
            <button type="button" class="btn-secundario min-h-11" [disabled]="pagina() >= paginas() || cargando()" (click)="paginaChange.emit(pagina() + 1)">
              Más antiguos <app-icono nombre="siguiente" [tamano]="16" />
            </button>
          </nav>
        }
      }
    </section>
  `,
})
export class ActivoLineaComponent {
  readonly items = input<EventoActivo[]>([]);
  readonly total = input(0);
  readonly pagina = input(1);
  readonly porPagina = input(30);
  readonly cargando = input(false);
  readonly paginaChange = output<number>();

  protected readonly estados = ESTADOS_EVENTO;
  protected readonly texto = textoEvento;
  protected readonly acta = actaEvento;
  protected readonly paginas = computed(() => Math.max(1, Math.ceil(this.total() / this.porPagina())));

  protected icono(e: EventoActivo): string {
    return ICONOS[e.tipo];
  }
}
