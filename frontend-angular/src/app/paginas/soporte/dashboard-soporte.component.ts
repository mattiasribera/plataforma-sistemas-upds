import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { CampoFechaComponent } from '../../compartido/campo-fecha.component';
import { PageHeaderComponent } from '../../compartido/page-header.component';
import { FilaRanking } from '../../compartido/barras-ranking.component';
import { fechaLarga, hoyIso, MESES } from '../../core/fechas';
import { ModalComponent } from '../../compartido/modal.component';
import { NotificacionesService } from '../../core/notificaciones.service';
import { DashboardSoporte, PanelSoporteService } from '../../core/panel-soporte.service';
import { AtencionSoporte, SoporteService } from '../../core/soporte.service';
import { DiaAtencionesSoporteComponent } from './dia-atenciones-soporte.component';
import { AlcanceDashboard, DashboardSoporteVistaComponent, NivelAlcance } from './dashboard-soporte-vista.component';
import { MesesDashboard, RANGOS_DASHBOARD, RangoDashboard, cantidadMeses, periodoDashboard, sumarMeses } from './dashboard-soporte-calculos';

const SIN_ALCANCE: AlcanceDashboard = { padre: null, grupo: null, area: null };

/** Attentions opened in the modal: a range of days and an area (null = the board's scope) */
interface ConsultaDashboard {
  desde: string;
  hasta: string;
  areaId: number | null;
  titulo: string;
}

/** Everything the board shows for one period and scope */
interface CargaDashboard {
  datos: DashboardSoporte;
  anterior: DashboardSoporte | null;
  tendencia: DashboardSoporte | null;
}

/**
 * Soporte dashboard (container). Quick periods (Este mes, Mes pasado, Últimos 3 meses, Este
 * año, Personalizado) that apply on tap, plus the sector › dependency › area drill-down. Each
 * change asks GET /atenciones/dashboard for the period, for the previous one (the changes) and,
 * for short periods, for the last 6 months (the trend). A tapped calendar day opens its
 * attentions in a modal.
 */
@Component({
  selector: 'app-dashboard-soporte',
  imports: [CampoFechaComponent, PageHeaderComponent, ModalComponent, DashboardSoporteVistaComponent, DiaAtencionesSoporteComponent],
  template: `
    <app-page-header titulo="Dashboard" [descripcion]="descripcion()">
      <div acciones class="flex max-w-full gap-1.5 overflow-x-auto pb-1 sm:flex-wrap sm:justify-end sm:overflow-visible sm:pb-0" role="radiogroup" aria-label="Período">
        @for (r of rangos; track r.valor) {
          <button type="button" role="radio" [attr.aria-checked]="rango() === r.valor" (click)="elegirRango(r.valor)"
                  class="toque shrink-0 rounded-full border px-3 py-1.5 text-[13px] whitespace-nowrap transition-colors"
                  [class]="rango() === r.valor ? 'border-acento bg-acento font-bold text-white' : 'border-borde bg-superficie text-texto-2 hover:bg-superficie-2'">
            {{ r.texto }}
          </button>
        }
      </div>
    </app-page-header>

    @if (rango() === 'personalizado') {
      <div class="tarjeta mb-4 flex flex-wrap items-end gap-2 p-3">
        <div class="w-[calc(50%-0.25rem)] min-w-0 sm:w-auto">
          <label class="etiqueta" for="dash-desde">Desde</label>
          <app-campo-fecha inputId="dash-desde" modo="mes" class="block w-full sm:w-44" [valor]="desde || null" [max]="hasta || null" (valorChange)="desde = $event ?? ''" />
        </div>
        <div class="w-[calc(50%-0.25rem)] min-w-0 sm:w-auto">
          <label class="etiqueta" for="dash-hasta">Hasta</label>
          <app-campo-fecha inputId="dash-hasta" modo="mes" class="block w-full sm:w-44" [valor]="hasta || null" [min]="desde || null" (valorChange)="hasta = $event ?? ''" />
        </div>
        <button type="button" class="btn-primario min-h-11 flex-1 sm:flex-none" (click)="aplicarPropio()">Ver</button>
        @if (errorFiltro()) { <p class="m-0 w-full text-sm text-critico-texto">{{ errorFiltro() }}</p> }
      </div>
    }

    @if (carga(); as c) {
      <div class="transition-opacity" [class.opacity-60]="cargando()" [attr.aria-busy]="cargando()">
        <app-dashboard-soporte-vista [datos]="c.datos" [anterior]="c.anterior" [tendencia]="c.tendencia" [periodo]="periodo()" [alcance]="alcance()"
                                     [inactivosIds]="inactivos()" [hoy]="hoy"
                                     (elegir)="elegir($event)" (quitar)="quitar($event)" (limpiar)="limpiar()" (verDia)="abrirDia($event)" (verSemana)="abrirSemana($event)" (verMes)="abrirMes($event)" />
      </div>
    } @else if (cargando()) {
      <div class="space-y-3" role="status">
        <span class="sr-only">Cargando el dashboard…</span>
        <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
          @for (i of [1, 2, 3, 4]; track i) { <div class="h-28 animate-pulse rounded-tarjeta bg-superficie-3"></div> }
        </div>
        <div class="grid gap-3 lg:grid-cols-3">
          @for (i of [1, 2, 3]; track i) { <div class="h-20 animate-pulse rounded-tarjeta bg-superficie-3"></div> }
        </div>
        <div class="h-72 animate-pulse rounded-tarjeta bg-superficie-3"></div>
      </div>
    } @else {
      <div class="tarjeta py-10 text-center text-sm text-texto-2">
        <p>No se pudo cargar el dashboard.</p>
        <button class="btn-secundario btn-sm mt-3" (click)="cargar()">Reintentar</button>
      </div>
    }

    <app-modal [abierto]="!!consulta()" [titulo]="tituloDia()" ancho="lg" [cerrarConFondo]="true" (cerrar)="consulta.set(null)">
      @if (consulta()) { <app-dia-atenciones-soporte [atenciones]="diaAtenciones()" [error]="diaError()" /> }
    </app-modal>
  `,
})
export class DashboardSoporteComponent implements OnInit {
  private readonly panel = inject(PanelSoporteService);
  private readonly soporte = inject(SoporteService);
  private readonly notificaciones = inject(NotificacionesService);

  protected readonly hoy = hoyIso();
  protected readonly rangos = RANGOS_DASHBOARD;
  protected readonly rango = signal<RangoDashboard>('este_mes');
  /** Months of Personalizado once applied */
  private readonly propio = signal<MesesDashboard | null>(null);
  protected desde = '';
  protected hasta = '';
  protected readonly errorFiltro = signal('');

  protected readonly periodo = computed(() => periodoDashboard(this.rango(), this.hoy, this.propio() ?? undefined));
  protected readonly alcance = signal<AlcanceDashboard>(SIN_ALCANCE);
  protected readonly carga = signal<CargaDashboard | null>(null);
  protected readonly cargando = signal(false);
  /** Ids of deactivated technicians (Equipo lists them apart) */
  protected readonly inactivos = signal<ReadonlySet<number>>(new Set());
  /** Attentions opened from a calendar day or an area's week (null while loading) */
  protected readonly consulta = signal<ConsultaDashboard | null>(null);
  protected readonly diaAtenciones = signal<AtencionSoporte[] | null>(null);
  protected readonly diaError = signal(false);
  protected readonly tituloDia = computed(() => {
    const c = this.consulta();
    const n = this.diaAtenciones()?.length;
    if (!c) return '';
    return c.titulo + (n === undefined ? '' : ` · ${n} ${n === 1 ? 'atención' : 'atenciones'}`);
  });

  protected readonly descripcion = computed(() => {
    const a = this.alcance();
    const donde = a.area?.nombre ?? a.grupo?.nombre ?? a.padre?.nombre ?? 'todas las áreas';
    return `Soporte técnico · ${donde}`;
  });

  ngOnInit(): void {
    void this.cargar();
    void this.cargarInactivos();
  }

  protected elegirRango(r: RangoDashboard): void {
    this.errorFiltro.set('');
    if (r === 'personalizado') {
      const p = this.periodo().actual;
      this.desde ||= p.desde;
      this.hasta ||= p.hasta;
      this.rango.set(r);
      return;
    }
    if (r === this.rango()) return;
    this.rango.set(r);
    void this.cargar();
  }

  protected aplicarPropio(): void {
    if (!this.desde || !this.hasta) {
      this.errorFiltro.set('Elegí el mes Desde y el mes Hasta.');
      return;
    }
    if (this.desde > this.hasta) {
      this.errorFiltro.set('El mes Desde no puede ser posterior al mes Hasta.');
      return;
    }
    this.errorFiltro.set('');
    this.propio.set({ desde: this.desde, hasta: this.hasta });
    void this.cargar();
  }

  /** Drill-down click: a sector enters it, a dependency goes one level down, an area filters */
  protected elegir(f: FilaRanking): void {
    const clave = String(f.id ?? '');
    const id = Number(clave.slice(1));
    const nodo = { id, nombre: f.etiqueta };
    const a = this.alcance();
    if (clave.startsWith('p')) this.alcance.set({ padre: nodo, grupo: null, area: null });
    else if (clave.startsWith('g')) this.alcance.set({ ...a, grupo: nodo, area: null });
    else if (clave.startsWith('a')) this.alcance.set({ ...a, area: nodo });
    else return;
    void this.cargar();
  }

  /** Breadcrumb click: keep the levels above `nivel` */
  protected quitar(nivel: NivelAlcance): void {
    const a = this.alcance();
    if (nivel === 'padre') this.alcance.set(SIN_ALCANCE);
    else if (nivel === 'grupo') this.alcance.set({ ...a, grupo: null, area: null });
    else this.alcance.set({ ...a, area: null });
    void this.cargar();
  }

  protected limpiar(): void {
    this.alcance.set(SIN_ALCANCE);
    void this.cargar();
  }

  /** Id of the latest request, so a slow older answer never overwrites a newer one */
  private pedido = 0;

  protected async cargar(): Promise<void> {
    const a = this.alcance();
    const p = this.periodo();
    const filtro = (m: MesesDashboard) => ({
      ...m, grupo_padre_id: a.padre?.id ?? null, grupo_id: a.grupo?.id ?? null, area_id: a.area?.id ?? null,
    });
    const corto = cantidadMeses(p.actual) < 6;
    const actual = ++this.pedido;
    this.cargando.set(true);
    try {
      const [datos, anterior, tendencia] = await Promise.all([
        this.panel.dashboard(filtro(p.actual)),
        // The extras never break the board: without them it just shows less
        this.panel.dashboard(filtro(p.anterior)).catch(() => null),
        corto ? this.panel.dashboard(filtro({ desde: sumarMeses(p.actual.hasta, -5), hasta: p.actual.hasta })).catch(() => null) : Promise.resolve(null),
      ]);
      if (actual === this.pedido) this.carga.set({ datos, anterior, tendencia });
    } catch (e) {
      if (actual !== this.pedido) return;
      this.carga.set(null);
      this.notificaciones.error(e, 'No se cargó el dashboard');
    } finally {
      if (actual === this.pedido) this.cargando.set(false);
    }
  }

  /** Deactivated accounts, so Equipo can list the current team first */
  private async cargarInactivos(): Promise<void> {
    try {
      const usuarios = await this.soporte.usuarios(true);
      this.inactivos.set(new Set(usuarios.filter((u) => !u.activo).map((u) => u.id)));
    } catch {
      // Without the list everyone shows as active
    }
  }

  private pedidoDia = 0;

  /** A month of the trend: the whole month, within the board's area scope */
  protected abrirMes(mes: string): void {
    const ultimo = new Date(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0).getDate();
    void this.abrirConsulta({ desde: `${mes}-01`, hasta: `${mes}-${String(ultimo).padStart(2, '0')}`, areaId: null, titulo: `${MESES[Number(mes.slice(5, 7)) - 1]} ${mes.slice(0, 4)}` });
  }

  /** A calendar day: that day, within the board's area scope */
  protected abrirDia(fecha: string): void {
    const texto = fechaLarga(fecha);
    void this.abrirConsulta({ desde: fecha, hasta: fecha, areaId: null, titulo: texto.charAt(0).toUpperCase() + texto.slice(1) });
  }

  /** A week of an area's card: that area in those days */
  protected abrirSemana(s: { desde: string; hasta: string; areaId: number; area: string; rango: string }): void {
    void this.abrirConsulta({ desde: s.desde, hasta: s.hasta, areaId: s.areaId, titulo: `${s.area} · ${s.rango}` });
  }

  /**
   * The list API filters by month, not by day: walk each month's pages (newest first, up to
   * 200 rows each) until the range is passed, then keep the range and the area (the one given,
   * or the board's area scope).
   */
  private async abrirConsulta(c: ConsultaDashboard): Promise<void> {
    const actual = ++this.pedidoDia;
    this.consulta.set(c);
    this.diaAtenciones.set(null);
    this.diaError.set(false);
    const a = this.alcance();
    const filas: AtencionSoporte[] = [];
    try {
      for (let mes = c.desde.slice(0, 7); mes <= c.hasta.slice(0, 7); mes = sumarMeses(mes, 1)) {
        for (let pagina = 1; pagina <= 10; pagina++) {
          const p = await this.soporte.paginaAtenciones({ q: '', categoria: '', mes, usuarioId: null }, pagina, 200);
          filas.push(...p.items.filter((x) => x.fecha_registro >= c.desde && x.fecha_registro <= c.hasta));
          const ultima = p.items.at(-1);
          if (p.items.length < 200 || !ultima || ultima.fecha_registro < c.desde) break;
        }
      }
      if (actual !== this.pedidoDia) return;
      this.diaAtenciones.set(filas.filter((x) => c.areaId !== null
        ? x.area_id === c.areaId
        : (!a.padre || x.grupo_padre_id === a.padre.id) && (!a.grupo || x.grupo_id === a.grupo.id) && (!a.area || x.area_id === a.area.id)));
    } catch {
      if (actual === this.pedidoDia) this.diaError.set(true);
    }
  }
}
