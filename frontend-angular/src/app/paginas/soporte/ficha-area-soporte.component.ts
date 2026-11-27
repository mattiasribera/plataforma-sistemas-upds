import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { IconoComponent } from '../../compartido/icono.component';
import { MEDIOS_ATENCION, OpcionAtencion, SOLICITANTES_ATENCION, opcionAtencion } from './catalogo-atencion';
import { DashboardSoporte, PanelSoporteService } from '../../core/panel-soporte.service';
import { sumarDias } from '../../core/fechas';
import { AreaDashboard, MesesDashboard, cambioNodo, categoriaCorta, finDeMes, porDiaSemana, porSemana, rutaSpark } from './dashboard-soporte-calculos';

/** Solid color of each category (stacked bar and legend) */
const COLOR_CATEGORIA: Record<string, string> = {
  'Redes/Conectividad': '#2f6fd6',
  'Impresión': '#8b5cf6',
  'Cuentas/Accesos': '#d1951a',
  'Hardware': '#1f9d6b',
  'Software': '#0ea5b7',
  'Audio/Video': '#d6457a',
  'Sistemas académicos': '#0f766e',
  'Otros': '#94a0b8',
};

/** A label/value series as catalog options (name and icon) with count and share, most first */
function opcionesConConteo(catalogo: readonly OpcionAtencion[], serie: { labels: string[]; values: number[] } | undefined) {
  if (!serie) return [];
  const total = serie.values.reduce((s, v) => s + v, 0) || 1;
  return serie.labels
    .map((l, i) => ({ ...opcionAtencion(catalogo, l), total: serie.values[i] ?? 0, pct: Math.round(((serie.values[i] ?? 0) * 100) / total) }))
    .filter((x) => x.total > 0)
    .sort((a, b) => b.total - a.total);
}

function num(v: number): string {
  return Number(v).toLocaleString('es');
}

/**
 * Card of one area of the Soporte dashboard: what it asks for, who asks (Administrativo,
 * Docente…), the channel, which weekdays and the weekly trend. It asks GET
 * /atenciones/dashboard for that area and period by itself.
 */
@Component({
  selector: 'app-ficha-area-soporte',
  imports: [IconoComponent],
  template: `
    @let a = area();
    <div class="mb-4 min-w-0">
      <p class="m-0 truncate text-xs text-texto-3">{{ a.ruta || 'Sin sector' }}</p>
        <h3 class="m-0 font-titulo text-xl font-extrabold">{{ a.nombre }}</h3>
    </div>

    @if (datos(); as d) {
      <div class="transition-opacity" [class.opacity-60]="cargando()" [attr.aria-busy]="cargando()">
        <div class="mb-5 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          <div class="rounded-xl bg-superficie-2 px-3 py-2.5">
            <p class="m-0 text-[11.5px] text-texto-3">Atenciones</p>
            <p class="m-0 font-titulo text-xl font-extrabold tabular-nums">{{ a.total }}
              @if (cambio(); as c) { <span class="font-titulo text-[11px] font-bold" [class]="claseCambio(c.sentido)">{{ c.texto }}</span> }
            </p>
          </div>
          <div class="rounded-xl bg-superficie-2 px-3 py-2.5">
            <p class="m-0 text-[11.5px] text-texto-3">Fuera de turno</p>
            <p class="m-0 font-titulo text-xl font-extrabold tabular-nums">{{ numero(d.ficha.fuera_pct) }}%
              @if (fueraAlto()) { <span class="font-titulo text-[11px] font-bold text-critico-texto">alto</span> }
            </p>
          </div>
          <div class="min-w-0 rounded-xl bg-superficie-2 px-3 py-2.5">
            <p class="m-0 text-[11.5px] text-texto-3">Lo que más pide</p>
            <p class="m-0 truncate font-titulo text-base font-extrabold leading-7">{{ corta(d.ficha.dominante) }}
              @if (d.ficha.dominante) { <span class="text-[11px] font-bold text-texto-3">{{ numero(d.ficha.dominante_pct) }}%</span> }
            </p>
          </div>
          <div class="rounded-xl bg-superficie-2 px-3 py-2.5">
            <p class="m-0 text-[11.5px] text-texto-3">Llega más por</p>
            <p class="m-0 truncate font-titulo text-base font-extrabold leading-7">{{ medioTop()?.texto ?? '—' }}
              @if (medioTop(); as m) { <span class="text-[11px] font-bold text-texto-3">{{ m.pct }}%</span> }
            </p>
          </div>
        </div>

        <div class="grid gap-x-6 gap-y-5 xl:grid-cols-2">
          <section>
            <h4 class="m-0 mb-2 font-titulo text-[11.5px] font-extrabold tracking-wide text-texto-2 uppercase">Qué pide</h4>
            <div class="mb-2 flex h-3.5 overflow-hidden rounded-full bg-superficie-3" role="img" [attr.aria-label]="resumenCategorias()">
              @for (c of categorias(); track c.nombre) {
                <i class="block h-full" [style.width.%]="c.pct" [style.background]="c.color" [attr.title]="c.nombre + ': ' + c.total"></i>
              }
            </div>
            <ul class="m-0 flex list-none flex-col p-0 text-[13px]">
              @for (c of categorias(); track c.nombre) {
                <li class="grid grid-cols-[10px_minmax(0,1fr)_2rem_3rem] items-center gap-2 border-b border-borde py-1.5 last:border-0">
                  <i class="h-2.5 w-2.5 rounded-sm" [style.background]="c.color" aria-hidden="true"></i>
                  <span class="truncate text-texto-2">{{ c.nombre }}</span>
                  <b class="text-right font-mono text-xs">{{ c.total }}</b>
                  <span class="text-right font-mono text-[11px] text-texto-3">{{ redondo(c.pct) }}%</span>
                </li>
              }
            </ul>
          </section>

          <section>
            <h4 class="m-0 mb-2 font-titulo text-[11.5px] font-extrabold tracking-wide text-texto-2 uppercase">Quién pide más</h4>
            <ul class="m-0 flex list-none flex-col gap-2 p-0">
              @for (s of solicitantes(); track s.valor) {
                <li class="grid grid-cols-[28px_minmax(0,1fr)_5.5rem_2rem_2.5rem] items-center gap-2 text-[13px]">
                  <span class="grid h-7 w-7 place-items-center rounded-lg bg-acento-suave text-acento-texto" aria-hidden="true"><app-icono [nombre]="s.icono" [tamano]="15" /></span>
                  <span class="truncate">{{ s.texto }}</span>
                  <span class="h-1.5 overflow-hidden rounded-full bg-superficie-3" aria-hidden="true"><i class="block h-full rounded-full bg-acento" [style.width.%]="(s.total / solicitantes()[0].total) * 100"></i></span>
                  <span class="text-right font-mono text-xs font-semibold">{{ s.total }}</span>
                  <span class="text-right font-mono text-[11px] text-texto-3">{{ s.pct }}%</span>
                </li>
              } @empty {
                <li class="text-sm text-texto-3">Sin datos de quién pidió.</li>
              }
            </ul>
          </section>

          <section>
            <h4 class="m-0 mb-2 font-titulo text-[11.5px] font-extrabold tracking-wide text-texto-2 uppercase">Qué días pide</h4>
            <div class="flex h-24 items-end gap-2" role="img" [attr.aria-label]="resumenDias()">
              @for (d of dias(); track d.dia) {
                <div class="flex h-full flex-1 flex-col items-center justify-end gap-1">
                  <span class="font-mono text-[11px] font-semibold text-texto-2">{{ d.total }}</span>
                  <i class="block w-full max-w-10 rounded-t-md rounded-b-sm" [style.height.%]="d.alto" [class]="d.pico ? 'bg-acento' : 'bg-acento/45'"></i>
                  <span class="font-titulo text-[11px] font-bold text-texto-3">{{ d.dia }}</span>
                </div>
              }
            </div>
          </section>

          <section>
            <h4 class="m-0 mb-2 font-titulo text-[11.5px] font-extrabold tracking-wide text-texto-2 uppercase">Por semana</h4>
            @if (semanas().length > 1) {
              <div class="relative mt-8 h-20" (mouseleave)="semanaVista.set(null)">
                <svg class="absolute inset-0 h-full w-full text-acento" viewBox="0 0 300 70" preserveAspectRatio="none" aria-hidden="true">
                  <path [attr.d]="tendencia() + ' L300 70 L0 70Z'" fill="currentColor" opacity=".1" />
                  <path [attr.d]="tendencia()" fill="none" stroke="currentColor" stroke-width="2.2" vector-effect="non-scaling-stroke" stroke-linejoin="round" />
                </svg>
                @for (p of puntos(); track p.desde; let i = $index) {
                  @if (semanaVista() === i) {
                    <span class="pointer-events-none absolute top-0 bottom-0 w-px bg-acento/40" [style.left.%]="p.x" aria-hidden="true"></span>
                  }
                  <span class="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-superficie bg-acento transition-transform"
                        [class.scale-150]="semanaVista() === i" [style.left.%]="p.x" [style.top.%]="p.y" aria-hidden="true"></span>
                  <!-- Hover / focus area of the week -->
                  <button type="button" class="absolute top-0 bottom-0 -translate-x-1/2 cursor-pointer rounded-sm focus-visible:outline-2 focus-visible:outline-acento"
                          [style.left.%]="p.x" [style.width.%]="anchoSemana()" [attr.aria-label]="p.texto"
                          (mouseenter)="semanaVista.set(i)" (focus)="semanaVista.set(i)" (blur)="semanaVista.set(null)"
                          (click)="verSemana.emit({ desde: p.inicio, hasta: p.fin, rango: p.rango })"></button>
                }
                @if (semanaVista() !== null) {
                  @let p = puntos()[semanaVista()!];
                  <div class="pointer-events-none absolute -top-8 z-10 rounded-lg bg-texto px-2.5 py-1 text-xs whitespace-nowrap text-superficie shadow-lg"
                       [style.left.%]="p.x" [class]="p.x < 15 ? '' : p.x > 85 ? '-translate-x-full' : '-translate-x-1/2'" role="status">
                    <b>{{ p.total }} {{ p.total === 1 ? 'atención' : 'atenciones' }}</b> · {{ p.rango }} <span class="opacity-70">· tocá para verlas</span>
                  </div>
                }
              </div>
              <p class="m-0 mt-1 flex justify-between text-[11px] text-texto-3"><span>{{ puntos()[0].rango }}</span><span>{{ puntos().at(-1)!.rango }}</span></p>
            } @else {
              <p class="m-0 text-sm text-texto-3">Hace falta más de una semana con atenciones.</p>
            }
          </section>
        </div>
      </div>
    } @else if (error()) {
      <div class="py-8 text-center text-sm text-texto-2">
        <p class="m-0">No se pudo cargar el detalle del área.</p>
        <button type="button" class="btn-secundario btn-sm mt-3" (click)="cargar()">Reintentar</button>
      </div>
    } @else {
      <div class="space-y-3" role="status">
        <span class="sr-only">Cargando el detalle del área…</span>
        <div class="grid grid-cols-2 gap-2.5 lg:grid-cols-4">@for (i of [1, 2, 3, 4]; track i) { <div class="h-16 animate-pulse rounded-xl bg-superficie-3"></div> }</div>
        <div class="h-48 animate-pulse rounded-xl bg-superficie-3"></div>
      </div>
    }
  `,
})
export class FichaAreaSoporteComponent {
  private readonly panel = inject(PanelSoporteService);

  readonly area = input.required<AreaDashboard>();
  readonly meses = input.required<MesesDashboard>();
  /** Show the change against the previous period (only finished periods) */
  readonly conCambio = input(false);
  /** After-hours % of the whole board, to flag an area well above it */
  readonly fueraEquipo = input(0);
  /** A week of the chart was tapped: its days (cut to the period) */
  readonly verSemana = output<{ desde: string; hasta: string; rango: string }>();

  protected readonly datos = signal<DashboardSoporte | null>(null);
  protected readonly cargando = signal(false);
  protected readonly error = signal(false);
  protected readonly numero = num;
  protected readonly corta = categoriaCorta;
  private pedido = 0;

  constructor() {
    effect(() => {
      this.area().id;
      this.meses();
      untracked(() => void this.cargar());
    });
  }

  protected async cargar(): Promise<void> {
    const actual = ++this.pedido;
    this.cargando.set(true);
    this.error.set(false);
    try {
      const d = await this.panel.dashboard({ ...this.meses(), grupo_padre_id: null, grupo_id: null, area_id: this.area().id });
      if (actual === this.pedido) this.datos.set(d);
    } catch {
      if (actual === this.pedido) {
        this.datos.set(null);
        this.error.set(true);
      }
    } finally {
      if (actual === this.pedido) this.cargando.set(false);
    }
  }

  protected readonly cambio = computed(() => (this.conCambio() ? cambioNodo(this.area()) : null));
  protected readonly fueraAlto = computed(() => (this.datos()?.ficha.fuera_pct ?? 0) >= this.fueraEquipo() + 10);

  protected readonly categorias = computed(() => {
    const c = this.datos()?.charts.categoria;
    if (!c) return [];
    const total = c.values.reduce((s, v) => s + v, 0) || 1;
    return c.labels
      .map((nombre, i) => ({ nombre, total: c.values[i] ?? 0, pct: ((c.values[i] ?? 0) * 100) / total, color: COLOR_CATEGORIA[nombre] ?? COLOR_CATEGORIA['Otros'] }))
      .filter((x) => x.total > 0)
      .sort((x, y) => y.total - x.total);
  });

  /** Requester types (Administrativo, Docente…) by cases, with their name and icon */
  protected readonly solicitantes = computed(() => opcionesConConteo(SOLICITANTES_ATENCION, this.datos()?.charts.tipo_solicitante));
  /** The channel most of its requests come by */
  protected readonly medioTop = computed(() => opcionesConConteo(MEDIOS_ATENCION, this.datos()?.charts.medio)[0] ?? null);

  protected readonly dias = computed(() => {
    const dias = porDiaSemana(this.datos()?.charts.calendario.datos ?? []);
    const max = Math.max(1, ...dias.map((d) => d.total));
    return dias.map((d) => ({ ...d, alto: Math.max(3, (d.total / max) * 72), pico: d.total === max && d.total > 0 }));
  });

  protected readonly semanas = computed(() => porSemana(this.datos()?.charts.calendario.datos ?? []));
  protected readonly tendencia = computed(() => rutaSpark(this.semanas().map((s) => s.total), 300, 70));
  /** Week under the mouse (or focused) in the weekly chart */
  protected readonly semanaVista = signal<number | null>(null);
  /** Each week as a point of the chart (x, y in %, same scale as rutaSpark) with its dates, cut to the period */
  protected readonly puntos = computed(() => {
    const s = this.semanas();
    const valores = s.map((x) => x.total);
    const max = Math.max(...valores);
    const min = Math.min(...valores);
    const inicio = `${this.meses().desde}-01`;
    const fin = finDeMes(this.meses().hasta);
    return s.map((x, i) => {
      const desde = x.desde < inicio ? inicio : x.desde;
      const domingo = sumarDias(x.desde, 6);
      const hasta = domingo > fin ? fin : domingo;
      const rango = desde === hasta ? `el ${this.fechaCorta(desde)}` : `del ${this.fechaCorta(desde)} al ${this.fechaCorta(hasta)}`;
      return {
        desde: x.desde, inicio: desde, fin: hasta, total: x.total, rango,
        x: (i * 100) / (s.length - 1),
        y: ((70 - 3 - ((x.total - min) / (max - min || 1)) * 64) * 100) / 70,
        texto: `Semana ${rango}: ${x.total} ${x.total === 1 ? 'atención' : 'atenciones'}. Ver cuáles`,
      };
    });
  });
  protected readonly anchoSemana = computed(() => 100 / Math.max(1, this.semanas().length - 1));

  protected readonly resumenCategorias = computed(() =>
    'Qué pide: ' + this.categorias().map((c) => `${c.nombre} ${c.total}`).join(', '));
  protected readonly resumenDias = computed(() =>
    'Atenciones por día de la semana: ' + this.dias().map((d) => `${d.dia} ${d.total}`).join(', '));

  protected claseCambio(sentido: string): string {
    return sentido === 'sube' ? 'text-critico-texto' : sentido === 'baja' ? 'text-ok-texto' : 'text-texto-3';
  }

  protected redondo(v: number): number {
    return Math.round(v);
  }


  /** "2026-10-12" → "12/10" */
  protected fechaCorta(iso: string): string {
    return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  }
}
