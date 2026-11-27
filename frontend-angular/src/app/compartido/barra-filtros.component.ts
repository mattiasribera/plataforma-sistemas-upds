import { Component, computed, ElementRef, input, model, output, viewChild } from '@angular/core';
import { ConnectedPosition } from '@angular/cdk/overlay';
import { CdkMenu, CdkMenuItemRadio, CdkMenuTrigger } from '@angular/cdk/menu';
import {
  ChipFiltro, chipsActivos, CLAVE_BUSQUEDA, FiltroBarra, filtroActivo, InterruptorBarra, OpcionFiltro, opcionesConTodos,
  textoValor, ValorFiltro,
} from './barra-filtros';
import { IconoComponent } from './icono.component';

let siguienteId = 0;

const POSICIONES: ConnectedPosition[] = [
  { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: 4 },
  { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom', offsetY: -4 },
];

/**
 * Compact filter bar (presentational, DESIGN.md §9.8): one line with the search
 * (icon inside), one button per filter ("Tipo: Todos ▾") that opens its options,
 * on/off toggles, the page's own controls (projected) and the active filters as
 * removable chips plus "Limpiar". Every change applies at once.
 *
 * Removing a chip: the search clears itself; a filter emits `elegir` with its
 * "all" value; a toggle emits `alternar`; an extra chip emits `quitar`.
 */
@Component({
  selector: 'app-barra-filtros',
  imports: [CdkMenuTrigger, CdkMenu, CdkMenuItemRadio, IconoComponent],
  host: { class: 'mb-4 block' },
  template: `
    <div class="flex flex-wrap items-center gap-2" role="search" [attr.aria-label]="etiqueta()">
      @if (conBusqueda()) {
        <div class="relative w-full sm:w-auto sm:min-w-[200px] sm:flex-[0_1_300px]">
          <app-icono nombre="buscar" [tamano]="16" class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-texto-3" />
          <label class="sr-only" [for]="idBusqueda">{{ etiquetaBusqueda() }}</label>
          <input #campoBusqueda [id]="idBusqueda" type="search" maxlength="100" [placeholder]="placeholder()"
                 class="toque h-9 w-full rounded-lg border border-borde-fuerte bg-superficie pr-3 pl-9 text-base text-texto outline-none transition placeholder:text-texto-3 focus:border-acento focus:ring-2 focus:ring-acento-suave sm:text-sm"
                 [value]="busqueda()" (input)="busqueda.set(campoBusqueda.value)">
        </div>
      }
      @for (f of filtros(); track f.clave) {
        <button type="button" class="boton-filtro toque" [class.boton-filtro-activo]="activo(f)"
                [cdkMenuTriggerFor]="opciones" [cdkMenuTriggerData]="{ $implicit: f.clave }" [cdkMenuPosition]="posiciones">
          {{ f.etiqueta }}: <b>{{ texto(f) }}</b>
          <app-icono nombre="abajo" [tamano]="14" />
        </button>
      }
      @for (i of interruptores(); track i.clave) {
        <button type="button" class="boton-filtro toque" [attr.aria-pressed]="i.activo" (click)="alternar.emit(i.clave)">
          @if (i.icono) { <app-icono [nombre]="i.icono" [tamano]="14" /> }
          {{ i.etiqueta }}
        </button>
      }
      <ng-content />
      @if (chips().length) {
        <div class="flex min-w-0 flex-[1_1_auto] flex-wrap items-center gap-2" aria-label="Filtros activos" role="group">
          @for (c of chips(); track c.clave) {
            <button type="button" class="chip-quitar toque" [attr.aria-label]="'Quitar filtro ' + c.texto" (click)="quitarChip(c)">
              {{ c.texto }} <app-icono nombre="cerrar" [tamano]="14" />
            </button>
          }
          <button type="button" class="enlace-limpiar toque sm:ml-auto" (click)="limpiarTodo()">Limpiar</button>
        </div>
      }
    </div>

    <!-- The trigger keeps the data of its first opening: pass the key and read the current filter -->
    <ng-template #opciones let-clave>
      @if (filtroDe(clave); as f) {
        <div cdkMenu class="menu-flotante" [attr.aria-label]="f.etiqueta">
          @for (o of opcionesDe(f); track $index) {
            <button cdkMenuItemRadio type="button" class="item-menu toque justify-between" [cdkMenuItemChecked]="seleccionada(f, o)"
                    (cdkMenuItemTriggered)="elegir.emit({ clave: f.clave, valor: o.valor })">
              {{ o.texto }}
              <app-icono nombre="check" [tamano]="16" [class.invisible]="!seleccionada(f, o)" />
            </button>
          }
        </div>
      }
    </ng-template>
  `,
})
export class BarraFiltrosComponent {
  /** Search text (two-way) */
  readonly busqueda = model('');
  readonly conBusqueda = input(true);
  readonly placeholder = input('Buscar');
  readonly etiquetaBusqueda = input('Buscar');
  /** Accessible name of the bar */
  readonly etiqueta = input('Filtros');
  readonly filtros = input<readonly FiltroBarra[]>([]);
  readonly interruptores = input<readonly InterruptorBarra[]>([]);
  /** Chips of the page's own (projected) controls */
  readonly chipsExtra = input<readonly ChipFiltro[]>([]);

  readonly elegir = output<{ clave: string; valor: ValorFiltro }>();
  readonly alternar = output<string>();
  readonly quitar = output<string>();
  readonly limpiar = output<void>();

  protected readonly idBusqueda = `barra-filtros-${++siguienteId}`;
  protected readonly posiciones = POSICIONES;
  private readonly campoBusqueda = viewChild<ElementRef<HTMLInputElement>>('campoBusqueda');

  protected readonly chips = computed(() =>
    chipsActivos(this.conBusqueda() ? this.busqueda() : '', this.filtros(), this.interruptores(), this.chipsExtra()));

  protected readonly activo = filtroActivo;
  protected readonly texto = textoValor;
  protected readonly opcionesDe = opcionesConTodos;

  protected filtroDe(clave: string): FiltroBarra | undefined {
    return this.filtros().find((f) => f.clave === clave);
  }

  protected seleccionada(f: FiltroBarra, o: OpcionFiltro): boolean {
    return filtroActivo(f) ? o.valor === f.valor : o.valor === (f.todos ?? null);
  }

  protected quitarChip(c: ChipFiltro): void {
    const filtro = this.filtros().find((f) => f.clave === c.clave);
    if (c.clave === CLAVE_BUSQUEDA && this.conBusqueda()) this.busqueda.set('');
    else if (filtro) this.elegir.emit({ clave: filtro.clave, valor: filtro.todos ?? null });
    else if (this.interruptores().some((i) => i.clave === c.clave)) this.alternar.emit(c.clave);
    else this.quitar.emit(c.clave);
    this.enfocarBusqueda();
  }

  protected limpiarTodo(): void {
    this.limpiar.emit();
    this.enfocarBusqueda();
  }

  /** The removed chip disappears: keep the focus inside the bar */
  private enfocarBusqueda(): void {
    this.campoBusqueda()?.nativeElement.focus();
  }
}
