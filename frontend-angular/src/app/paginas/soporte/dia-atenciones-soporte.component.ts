import { Component, computed, effect, input, signal, untracked } from '@angular/core';
import { BarraFiltrosComponent } from '../../compartido/barra-filtros.component';
import { FiltroBarra, ValorFiltro } from '../../compartido/barra-filtros';
import { EstadoVacioComponent } from '../../compartido/estado-vacio.component';
import { IconoComponent } from '../../compartido/icono.component';
import { AtencionSoporte } from '../../core/soporte.service';
import { AtencionesSoporteTablaComponent } from './atenciones-soporte-tabla.component';
import { TicketSoporteComponent } from './ticket-soporte.component';

/** Text in the description, the solution or the área (accents and case ignored) */
export function coincideTexto(a: AtencionSoporte, q: string): boolean {
  const limpio = (s: string | null | undefined) => (s ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  const buscado = limpio(q.trim());
  if (!buscado) return true;
  return [a.descripcion, a.solucion, a.area_solicitante, a.area_nombre].some((c) => limpio(c).includes(buscado));
}

/**
 * The attentions of one day of the dashboard calendar, with the same filters as Atenciones de
 * soporte (search, category, technician) applied on the loaded day. A row opens its ticket in
 * place, read only, with a way back to the list.
 */
@Component({
  selector: 'app-dia-atenciones-soporte',
  imports: [BarraFiltrosComponent, EstadoVacioComponent, IconoComponent, AtencionesSoporteTablaComponent, TicketSoporteComponent],
  template: `
    @if (abierta(); as a) {
      <button type="button" class="toque mb-3 inline-flex items-center gap-1 font-titulo text-[13px] font-bold text-acento-texto hover:underline" (click)="abierta.set(null)">
        <app-icono nombre="anterior" [tamano]="16" /> Volver a la lista ({{ atenciones()?.length }})
      </button>
      <app-ticket-soporte [atencion]="a" />
    } @else if (atenciones(); as lista) {
      <app-barra-filtros etiqueta="Filtros de las atenciones" placeholder="Buscar por área, qué pasó o solución"
                         [busqueda]="q()" (busquedaChange)="q.set($event)" [filtros]="filtros()"
                         (elegir)="elegirFiltro($event.clave, $event.valor)" (quitar)="elegirFiltro($event, null)" (limpiar)="limpiarFiltros()" />
      @if (!lista.length) {
        <p class="m-0 py-6 text-center text-sm text-texto-3">No hay atenciones registradas en esas fechas.</p>
      } @else if (!filtradas().length) {
        <app-estado-vacio variante="sin-resultados" titulo="Ninguna atención coincide con los filtros"
                          descripcion="Prueba con otra categoría o técnico." accion="Limpiar filtros" (accionar)="limpiarFiltros()" />
      } @else {
        <p class="m-0 mb-2 text-xs text-texto-3" aria-live="polite">{{ filtradas().length }} de {{ lista.length }} atenciones</p>
        <app-atenciones-soporte-tabla [atenciones]="filtradas()" (ver)="abierta.set($event)" />
      }
    } @else if (error()) {
      <p class="m-0 py-6 text-center text-sm text-critico-texto">No se pudieron cargar las atenciones.</p>
    } @else {
      <div class="space-y-2" role="status">
        <span class="sr-only">Cargando las atenciones…</span>
        @for (i of [1, 2, 3, 4]; track i) { <div class="h-14 animate-pulse rounded-tarjeta bg-superficie-3"></div> }
      </div>
    }
  `,
})
export class DiaAtencionesSoporteComponent {
  /** The day's attentions (null while loading) */
  readonly atenciones = input<AtencionSoporte[] | null>(null);
  readonly error = input(false);

  protected readonly q = signal('');
  protected readonly categoria = signal('');
  protected readonly tecnico = signal<number | null>(null);
  protected readonly abierta = signal<AtencionSoporte | null>(null);

  constructor() {
    // Another day: start over
    effect(() => {
      this.atenciones();
      untracked(() => {
        this.limpiarFiltros();
        this.abierta.set(null);
      });
    });
  }

  /** Only the categories and technicians of that day, with their counts */
  protected readonly filtros = computed<FiltroBarra[]>(() => {
    const lista = this.atenciones() ?? [];
    const contar = <K>(clave: (a: AtencionSoporte) => K) => {
      const m = new Map<K, number>();
      for (const a of lista) m.set(clave(a), (m.get(clave(a)) ?? 0) + 1);
      return m;
    };
    const cats = [...contar((a) => a.categoria)].sort((a, b) => b[1] - a[1]);
    const nombres = new Map(lista.map((a) => [a.usuario_id, a.usuario_nombre]));
    const tecs = [...contar((a) => a.usuario_id)].sort((a, b) => b[1] - a[1]);
    return [
      { clave: 'categoria', etiqueta: 'Categoría', valor: this.categoria(), todos: '', textoTodos: 'Todas',
        opciones: cats.map(([c, n]) => ({ valor: c, texto: `${c} (${n})` })) },
      { clave: 'tecnico', etiqueta: 'Técnico', valor: this.tecnico(),
        opciones: tecs.map(([id, n]) => ({ valor: id, texto: `${nombres.get(id)} (${n})` })) },
    ];
  });

  protected readonly filtradas = computed(() =>
    (this.atenciones() ?? []).filter((a) =>
      (!this.categoria() || a.categoria === this.categoria()) &&
      (this.tecnico() === null || a.usuario_id === this.tecnico()) &&
      coincideTexto(a, this.q())));

  protected elegirFiltro(clave: string, valor: ValorFiltro): void {
    if (clave === 'categoria') this.categoria.set((valor as string) ?? '');
    if (clave === 'tecnico') this.tecnico.set((valor as number | null) ?? null);
  }

  protected limpiarFiltros(): void {
    this.q.set('');
    this.categoria.set('');
    this.tecnico.set(null);
  }
}
