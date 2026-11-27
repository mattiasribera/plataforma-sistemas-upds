import { Component, computed, input, output } from '@angular/core';
import { EstadoChipComponent } from '../../compartido/estado-chip.component';
import { EstadoVacioComponent } from '../../compartido/estado-vacio.component';
import { FechaPipe } from '../../compartido/fecha.pipe';
import { FiltrosComponent } from '../../compartido/filtros.component';
import { IconoComponent } from '../../compartido/icono.component';
import { EventoPc, TipoEventoPc } from '../../core/modelos';

export const TIPOS_EVENTO_PC: { valor: TipoEventoPc; texto: string; icono: string }[] = [
  { valor: 'atencion', texto: 'Atenciones', icono: 'registros' },
  { valor: 'estado', texto: 'Cambios de estado', icono: 'historial' },
  { valor: 'software', texto: 'Software', icono: 'software' },
  { valor: 'baja', texto: 'Solicitudes de baja', icono: 'alerta' },
];

const TEXTO_ESTADO: Record<string, string> = { operativa: 'Activa', inactiva: 'Inactiva', mantenimiento: 'Mantenimiento', baja: 'De baja' };
const ORIGEN: Record<string, string> = {
  alta: 'Alta en el inventario', manual: 'Cambio desde el croquis', ticket: 'Mantenimiento correctivo',
  baja: 'Solicitud de baja aprobada', sistema: 'Cambio del sistema', migrado: 'Estado al migrar el historial',
};
const TIPO_ATENCION: Record<string, string> = {
  docente: 'Atención a docente', programas: 'Programas', preventivo: 'Mantenimiento preventivo',
  correctivo: 'Mantenimiento correctivo', personal: 'Atención personal', cambio_estado: 'Cambio de estado',
  apertura_lab: 'Apertura de laboratorio', cierre_lab: 'Cierre de laboratorio',
};
const ESTADOS_EVENTO = {
  instalado: { etiqueta: 'Instalado', tono: 'exito' },
  falta: { etiqueta: 'Falta', tono: 'aviso' },
  dañado: { etiqueta: 'Dañado', tono: 'error' },
  aprobada: { etiqueta: 'Aprobada', tono: 'error' },
  rechazada: { etiqueta: 'Rechazada', tono: 'neutro' },
} as const;

/** Timeline of a PC with its type filter and pager (presentational) */
@Component({
  selector: 'app-ficha-pc-linea',
  imports: [EstadoChipComponent, EstadoVacioComponent, FechaPipe, FiltrosComponent, IconoComponent],
  template: `
    <section aria-labelledby="fp-linea">
      <h2 id="fp-linea" class="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">Historial</h2>
      <app-filtros [activos]="tipos().length ? 1 : 0" etiqueta="Filtrar el historial" (limpiar)="tiposChange.emit([])">
        <div class="sm:col-span-2 lg:col-span-4">
          <p class="etiqueta" id="fp-tipos">Tipo de evento</p>
          <div class="flex flex-wrap gap-2" role="group" aria-labelledby="fp-tipos">
            @for (t of tiposEvento; track t.valor) {
              <button type="button" class="btn-secundario btn-sm min-h-11" [attr.aria-pressed]="tipos().includes(t.valor)"
                      [class.ring-2]="tipos().includes(t.valor)" [class.ring-marca-500]="tipos().includes(t.valor)" (click)="alternar(t.valor)">
                <app-icono [nombre]="t.icono" [tamano]="15" /> {{ t.texto }}
                <span class="chip bg-slate-100 text-slate-700">{{ conteos()[t.valor] ?? 0 }}</span>
              </button>
            }
          </div>
        </div>
      </app-filtros>

      @if (cargando() && !items().length) {
        <p class="p-6 text-center text-sm text-slate-500">Cargando historial…</p>
      } @else {
        <ol class="relative space-y-2 border-l border-slate-200 pl-4 dark:border-slate-700">
          @for (e of items(); track e.tipo + e.id + e.en) {
            <li class="tarjeta relative p-3">
              <span class="absolute -left-[1.4rem] top-4 flex h-5 w-5 items-center justify-center rounded-full bg-marca-50 text-marca-700 ring-2 ring-white dark:ring-slate-900">
                <app-icono [nombre]="icono(e.tipo)" [tamano]="12" />
              </span>
              <div class="flex flex-wrap items-baseline justify-between gap-2">
                <p class="text-sm font-semibold">{{ titulo(e) }}</p>
                <time class="text-xs text-slate-500" [attr.datetime]="e.en">{{ e.en | fecha: 'fechaHora' }}</time>
              </div>
              <div class="mt-1 flex flex-wrap items-center gap-2 text-sm">
                @switch (e.tipo) {
                  @case ('estado') {
                    @if (e.estado_anterior) { <app-estado-chip [estado]="e.estado_anterior" /> <span aria-hidden="true">→</span> }
                    @else { <span class="sr-only">Estado:</span> }
                    @if (e.estado_nuevo) { <app-estado-chip [estado]="e.estado_nuevo" /> }
                  }
                  @case ('atencion') {
                    <span class="text-slate-700 dark:text-slate-300">{{ e.titulo }}</span>
                    @if (e.estado) { <app-estado-chip [estado]="e.estado" /> }
                  }
                  @default {
                    @if (e.estado) { <app-estado-chip [estado]="e.estado" [mapa]="estadosEvento" /> }
                  }
                }
              </div>
              @if (e.detalle) { <p class="mt-1 text-sm text-slate-600 dark:text-slate-400">{{ e.detalle }}</p> }
              @if (e.por) { <p class="mt-1 text-xs text-slate-500">{{ e.por }}</p> }
            </li>
          } @empty {
            <app-estado-vacio [variante]="tipos().length ? 'sin-resultados' : 'sin-datos'"
                              [titulo]="tipos().length ? 'Ningún evento de ese tipo' : 'Esta PC aún no tiene historial'"
                              [descripcion]="tipos().length ? 'Prueba con otro tipo o limpia el filtro.' : 'Aquí aparecerán sus atenciones, cambios de estado, software y bajas.'"
                              [accion]="tipos().length ? 'Limpiar filtro' : ''" (accionar)="tiposChange.emit([])" />
          }
        </ol>
        @if (paginas() > 1) {
          <nav class="mt-3 flex items-center justify-between gap-2" aria-label="Páginas del historial">
            <button type="button" class="btn-secundario min-h-11" [disabled]="pagina() <= 1 || cargando()" (click)="paginaChange.emit(pagina() - 1)">
              <app-icono nombre="anterior" [tamano]="16" /> Más recientes
            </button>
            <span class="text-sm text-slate-600">Página {{ pagina() }} de {{ paginas() }} · {{ total() }} eventos</span>
            <button type="button" class="btn-secundario min-h-11" [disabled]="pagina() >= paginas() || cargando()" (click)="paginaChange.emit(pagina() + 1)">
              Más antiguos <app-icono nombre="siguiente" [tamano]="16" />
            </button>
          </nav>
        }
      }
    </section>
  `,
})
export class FichaPcLineaComponent {
  readonly items = input<EventoPc[]>([]);
  readonly total = input(0);
  readonly pagina = input(1);
  readonly porPagina = input(20);
  readonly conteos = input<Partial<Record<TipoEventoPc, number>>>({});
  readonly tipos = input<TipoEventoPc[]>([]);
  readonly cargando = input(false);
  readonly tiposChange = output<TipoEventoPc[]>();
  readonly paginaChange = output<number>();

  protected readonly tiposEvento = TIPOS_EVENTO_PC;
  protected readonly estadosEvento = ESTADOS_EVENTO;
  protected readonly paginas = computed(() => Math.max(1, Math.ceil(this.total() / this.porPagina())));

  protected alternar(tipo: TipoEventoPc): void {
    const actuales = this.tipos();
    this.tiposChange.emit(actuales.includes(tipo) ? actuales.filter((t) => t !== tipo) : [...actuales, tipo]);
  }

  protected icono(tipo: TipoEventoPc): string {
    return TIPOS_EVENTO_PC.find((t) => t.valor === tipo)?.icono ?? 'info';
  }

  protected titulo(e: EventoPc): string {
    switch (e.tipo) {
      case 'estado': {
        const origen = ORIGEN[e.subtipo ?? ''] ?? 'Cambio de estado';
        return e.subtipo === 'alta' || e.subtipo === 'migrado'
          ? `${origen}: ${TEXTO_ESTADO[e.estado_nuevo ?? ''] ?? e.estado_nuevo}`
          : origen;
      }
      case 'atencion': return TIPO_ATENCION[e.subtipo ?? ''] ?? 'Atención';
      case 'software': return `Software: ${e.titulo ?? ''}`;
      case 'baja': return `Solicitud de baja: ${e.titulo ?? ''}`;
    }
  }
}
