import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { CifraDirective } from './cifra.directive';
import { IconoComponent } from './icono.component';

/**
 * Content of a KPI card (DESIGN.md §9.7): label, big number with optional unit, an
 * optional change against the previous period and a note. Presentational; the page
 * owns the container (`.tarjeta p-4`, or a `button.tarjeta` that opens the detail).
 *
 * ```html
 * <button class="tarjeta p-4 text-left" (click)="ver()">
 *   <app-kpi etiqueta="Tickets del periodo" [valor]="131" [delta]="12.5" nota="Periodo anterior: 116" [enlace]="true" />
 * </button>
 * ```
 */
@Component({
  selector: 'app-kpi',
  imports: [DecimalPipe, IconoComponent, CifraDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'flex h-full min-w-0 flex-col' },
  template: `
    <span class="flex items-start justify-between gap-2 text-[13px] font-medium text-texto-2">
      <span class="min-w-0">{{ etiqueta() }}</span>
      @if (enlace()) { <app-icono nombre="siguiente" [tamano]="14" class="mt-0.5 shrink-0 text-texto-2" /> }
    </span>
    <span class="mt-1 block truncate leading-tight font-semibold tabular-nums" [class]="claseValor()" [title]="valor()">
      <span [appCifra]="valor()"></span>@if (unidad()) {<span class="text-lg font-semibold">{{ unidad() }}</span>}
    </span>
    @if (delta() !== null) {
      <span class="mt-1 inline-flex w-fit items-center gap-1 rounded-full px-1.5 py-0.5 text-xs font-medium tabular-nums" [class]="claseDelta()">
        <app-icono [nombre]="delta()! >= 0 ? 'arriba' : 'abajo'" [tamano]="12" />
        {{ delta()! >= 0 ? '+' : '−' }}{{ abs() | number: '1.0-0' }}% <span class="font-normal">{{ textoDelta() }}</span>
      </span>
    }
    <ng-content />
    @if (nota()) {
      <span class="mt-auto block pt-1 text-xs text-texto-2">{{ nota() }}</span>
    }
  `,
})
export class KpiComponent {
  readonly etiqueta = input.required<string>();
  readonly valor = input.required<string | number>();
  /** Suffix in a smaller size ('%', ' h', '/247') */
  readonly unidad = input('');
  readonly nota = input('');
  /** Change in % against the previous period; null = no comparison */
  readonly delta = input<number | null>(null);
  readonly textoDelta = input('vs periodo anterior');
  /** Whether a rise is good (tickets solved) or neutral; default neutral (marca tint) */
  readonly subirEsBueno = input<boolean | null>(null);
  /** Highlights the number as something to look at (amber) */
  readonly alerta = input(false);
  /** Smaller value for words instead of numbers ("Redes/Conectividad") */
  readonly textual = input(false);
  /** Shows the chevron of a card that opens a detail */
  readonly enlace = input(false);

  protected readonly abs = computed(() => Math.abs(this.delta() ?? 0));
  protected readonly claseValor = computed(() =>
    `${this.textual() ? 'font-titulo text-xl' : 'font-mono text-3xl'} ${this.alerta() ? 'text-atencion-texto' : 'text-texto'}`);
  protected readonly claseDelta = computed(() => {
    const d = this.delta() ?? 0;
    const bueno = this.subirEsBueno();
    if (bueno === null || d === 0) return 'bg-acento-suave text-acento-texto';
    return (d > 0) === bueno ? 'bg-ok-fondo text-ok-texto' : 'bg-critico-fondo text-critico-texto';
  });
}
