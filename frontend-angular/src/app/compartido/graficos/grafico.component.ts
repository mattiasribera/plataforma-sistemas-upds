import { afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, ElementRef, inject, input, output, signal } from '@angular/core';
import { NgxEchartsDirective, provideEchartsCore } from 'ngx-echarts';
import type { ECharts, EChartsCoreOption } from 'echarts/core';
import { TemaService } from '../../core/tema.service';
import { EstadoVacioComponent } from '../estado-vacio.component';
import { IconoComponent } from '../icono.component';
import { coloresTema, crearTemaGraficos, resolverVariables } from './tema-graficos';

/** Accessible data behind a chart: one header row and the rows as text/numbers */
export interface DatosTablaGrafico {
  columnas: string[];
  filas: (string | number)[][];
}

let siguienteId = 0;

/**
 * A data item counts when it holds a non-zero number: `5`, `{ value: 5 }`, a radar
 * `{ value: [..] }` or scatter `[x, y]` with any non-zero entry, a heatmap `[x, y, v]` with v ≠ 0.
 */
function tieneValor(item: unknown): boolean {
  if (typeof item === 'number') return item !== 0;
  if (Array.isArray(item)) return item.length === 3 ? tieneValor(item[2]) : item.some(tieneValor);
  if (item && typeof item === 'object') {
    const v = (item as { value?: unknown }).value;
    return Array.isArray(v) ? v.some(tieneValor) : tieneValor(v);
  }
  return false;
}

/** True when no series has a non-zero value: an all-zero chart is shown as the empty state */
function sinDatos(opciones: EChartsCoreOption): boolean {
  const series = opciones['series'];
  const lista = Array.isArray(series) ? series : series ? [series] : [];
  return !lista.some((s) => ((s as { data?: unknown[] })?.data ?? []).some(tieneValor));
}

/**
 * Chart card on Apache ECharts (DESIGN.md §7 "Charts"). Presentational: the page
 * builds the ECharts `opciones`; the wrapper adds the UPDS theme (light/dark), the
 * title, Spanish aria description, PNG export, resize, loading skeleton, empty
 * state and an accessible data table ("Ver como tabla").
 *
 * ECharts itself is loaded on demand (`echarts-setup.ts`) the first time a chart
 * is drawn, so it never weighs on the main bundle.
 *
 * ```html
 * <app-grafico titulo="Tickets por día" [opciones]="opcionesDias()" [datosTabla]="tablaDias()" [cargando]="cargando()" />
 * ```
 */
@Component({
  selector: 'app-grafico',
  imports: [NgxEchartsDirective, EstadoVacioComponent, IconoComponent],
  providers: [provideEchartsCore({ echarts: () => import('./echarts-setup') })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block min-w-0' },
  template: `
    <figure class="flex h-full min-w-0 flex-col" [class.tarjeta]="tarjeta()" [class.p-4]="tarjeta()" [attr.aria-labelledby]="id + '-titulo'">
      <div class="mb-3 flex items-start justify-between gap-2">
        <div class="min-w-0">
          <h3 [id]="id + '-titulo'" class="font-semibold text-texto">{{ titulo() }}</h3>
          @if (subtitulo()) {
            <p class="text-xs text-texto-2">{{ subtitulo() }}</p>
          }
        </div>
        @if (!cargando() && !vacio()) {
          <div class="no-imprimir flex shrink-0 items-center gap-1">
            @if (datosTabla()) {
              <button type="button" class="btn-fantasma btn-sm pointer-coarse:min-h-11" [attr.aria-expanded]="verTabla()"
                      [attr.aria-controls]="id + '-tabla'" (click)="verTabla.set(!verTabla())">
                <app-icono [nombre]="verTabla() ? 'grafico' : 'lista'" [tamano]="16" />
                <span class="hidden sm:inline">{{ verTabla() ? 'Ver gráfico' : 'Ver como tabla' }}</span>
              </button>
            }
            <button type="button" class="btn-fantasma btn-sm pointer-coarse:min-h-11 pointer-coarse:min-w-11" [disabled]="!grafico() || verTabla()"
                    title="Descargar como imagen PNG" aria-label="Descargar el gráfico como imagen PNG" (click)="exportar()">
              <app-icono nombre="descargar" [tamano]="16" />
            </button>
          </div>
        }
      </div>

      @if (cargando()) {
        <div class="animate-pulse rounded-md bg-superficie-3" [style.height.px]="alto()" role="status">
          <span class="sr-only">Cargando {{ titulo() }}…</span>
        </div>
      } @else if (vacio()) {
        <app-estado-vacio [titulo]="textoVacio()" [descripcion]="descripcionVacio()" icono="grafico" />
      } @else {
        <div echarts class="w-full min-w-0" [class.hidden]="verTabla()" [style.height.px]="alto()"
             [options]="opcionesFinales()" [theme]="tema()" [initOpts]="opcionesInicio" (chartInit)="grafico.set($event)" (chartClick)="clic.emit($event)"></div>
        @if (datosTabla(); as t) {
          <div [id]="id + '-tabla'" class="overflow-x-auto" [class.sr-only]="!verTabla()" [style.max-height.px]="verTabla() ? alto() : null">
            <table class="tabla">
              <caption class="sr-only">{{ titulo() }}</caption>
              <thead>
                <tr>
                  @for (c of t.columnas; track $index) {
                    <th scope="col" class="!text-texto-2" [class.text-right]="$index > 0">{{ c }}</th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (f of t.filas; track $index) {
                  <tr>
                    @for (v of f; track $index) {
                      @if ($first) {
                        <th scope="row" class="!bg-transparent font-normal text-texto">{{ v }}</th>
                      } @else {
                        <td class="text-right tabular-nums">{{ v }}</td>
                      }
                    }
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      }
    </figure>
  `,
})
export class GraficoComponent {
  private readonly temaService = inject(TemaService);

  /** Visible title (h3); also names the PNG file and the table caption */
  readonly titulo = input.required<string>();
  readonly subtitulo = input('');
  /** ECharts option built by the page (series, axes, tooltip…) */
  readonly opciones = input.required<EChartsCoreOption>();
  /** Height of the drawing area in px */
  readonly alto = input(260);
  /** Shows a skeleton of the same height instead of the chart */
  readonly cargando = input(false);
  /** Same data as a table: hidden for sighted users until "Ver como tabla", always read by screen readers */
  readonly datosTabla = input<DatosTablaGrafico | null>(null);
  /** Spoken description; empty = ECharts describes the series in Spanish */
  readonly descripcion = input('');
  /** Forces the empty state; by default it shows when every value is zero or missing */
  readonly sinDatos = input<boolean | null>(null);
  readonly textoVacio = input('Sin datos para este periodo');
  readonly descripcionVacio = input('');
  /** Draws its own card (`.tarjeta p-4`); false when it already sits inside one */
  readonly tarjeta = input(true);
  /** A mark of the chart was clicked (ECharts click params: seriesIndex, dataIndex, value…) */
  readonly clic = output<{ seriesIndex?: number; dataIndex: number; value?: unknown }>();

  protected readonly id = `grafico-${++siguienteId}`;
  protected readonly verTabla = signal(false);
  protected readonly grafico = signal<ECharts | null>(null);
  private readonly menosMovimiento = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  protected readonly opcionesInicio = { renderer: 'canvas' as const, locale: 'ES' };

  protected readonly vacio = computed(() => this.sinDatos() ?? sinDatos(this.opciones()));

  /** Rebuilt when the light/dark mode changes (ngx-echarts re-creates the chart on a new theme) */
  protected readonly tema = computed(() => {
    this.temaService.modo();
    return crearTemaGraficos();
  });

  /** Page options + aria, with every `var(--…)` colour resolved for the current mode */
  /** Width of the card in 40px steps (0 = not measured yet); only a step change re-renders */
  private readonly ancho = signal(0);

  constructor() {
    const host = inject(ElementRef<HTMLElement>).nativeElement as HTMLElement;
    const destruir = inject(DestroyRef);
    afterNextRender(() => {
      const medir = () => this.ancho.set(Math.round(host.clientWidth / 40) * 40);
      medir();
      const observador = new ResizeObserver(medir);
      observador.observe(host);
      destruir.onDestroy(() => observador.disconnect());
    });
  }

  /** Page options + aria, with every `var(--…)` colour resolved for the current mode */
  protected readonly opcionesFinales = computed<EChartsCoreOption>(() => {
    this.temaService.modo();
    const descripcion = this.descripcion();
    return resolverVariables({
      // DESIGN.md §4: prefers-reduced-motion turns every animation off
      animation: !this.menosMovimiento,
      ...ajustarAncho(this.opciones(), this.ancho()),
      aria: { enabled: true, ...(descripcion ? { label: { description: descripcion } } : {}) },
    });
  });

  /** Downloads the chart as a 2× PNG on the card background */
  protected exportar(): void {
    const grafico = this.grafico();
    if (!grafico) return;
    const url = grafico.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: coloresTema().superficie });
    const enlace = document.createElement('a');
    enlace.href = url;
    enlace.download = `${nombreArchivo(this.titulo())}.png`;
    enlace.click();
  }
}

/**
 * Narrow cards (phones): category labels of horizontal bars take at most a third of the
 * width, and value axes use fewer ticks so their numbers do not collide.
 */
function ajustarAncho(opciones: EChartsCoreOption, ancho: number): EChartsCoreOption {
  if (!ancho || ancho >= 560) return opciones;
  const ajustar = (eje: unknown) => {
    if (!eje || typeof eje !== 'object' || Array.isArray(eje)) return eje;
    const e = eje as { type?: string; axisLabel?: { width?: number } };
    if (e.type === 'value') return { ...e, splitNumber: 3 };
    if (e.type === 'category' && e.axisLabel?.width) {
      return { ...e, axisLabel: { ...e.axisLabel, width: Math.min(e.axisLabel.width, Math.round(ancho / 3)) } };
    }
    return eje;
  };
  const copia = { ...opciones };
  if (copia['xAxis']) copia['xAxis'] = ajustar(copia['xAxis']);
  if (copia['yAxis']) copia['yAxis'] = ajustar(copia['yAxis']);
  return copia;
}

/** 'Tickets por día' -> 'tickets-por-dia' */
function nombreArchivo(texto: string): string {
  const base = texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return base || 'grafico';
}
