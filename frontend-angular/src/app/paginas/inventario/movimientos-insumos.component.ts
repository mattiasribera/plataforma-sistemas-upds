import { Component, computed, effect, inject, OnInit, signal, untracked } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { environment } from '../../../environments/environment';
import { ChipFiltro, FiltroBarra } from '../../compartido/barra-filtros';
import { BarraFiltrosComponent } from '../../compartido/barra-filtros.component';
import { OpcionBuscador } from '../../compartido/buscador.component';
import { EsqueletoComponent } from '../../compartido/esqueleto.component';
import { faseCarga } from '../../compartido/estado-carga';
import { EstadoErrorComponent } from '../../compartido/estado-error.component';
import { EstadoVacioComponent } from '../../compartido/estado-vacio.component';
import { FechaPipe } from '../../compartido/fecha.pipe';
import { FiltroFechasComponent } from '../../compartido/filtro-fechas.component';
import { IconoComponent } from '../../compartido/icono.component';
import { PageHeaderComponent } from '../../compartido/page-header.component';
import { PaginadorComponent } from '../../compartido/paginador.component';
import { chipsRango } from '../../compartido/rango-fechas';
import { fechaActual } from '../../core/fechas';
import { InsumosService, MovimientoInsumo, TipoMovimiento } from '../../core/insumos.service';
import { InventarioService } from '../../core/inventario.service';
import { JerarquiaService } from '../../core/jerarquia.service';
import { NOMBRE_MOVIMIENTO, parametrosMovimientos, textoMovimiento } from './insumos';
import { opcionesArea } from './inventario';
import { InventarioSeccionesComponent } from './inventario-secciones.component';

/** Positive integer of a query param, or null */
function idDeRuta(valor: string | null): number | null {
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * Insumo movements (container, `/inventario/insumos/movimientos`): the whole ledger of every
 * insumo, newest first, with server-side filters (tipo, área, activo, La Paz dates) and pages.
 * Deep links: `?atencion_id=` (a Soporte ticket's salidas) and `?activo_id=`.
 */
@Component({
  selector: 'app-movimientos-insumos',
  imports: [PageHeaderComponent, InventarioSeccionesComponent, BarraFiltrosComponent, FiltroFechasComponent, EstadoVacioComponent, EsqueletoComponent, EstadoErrorComponent, FechaPipe,
    IconoComponent, PaginadorComponent],
  template: `
    <app-page-header titulo="Movimientos de insumos" [descripcion]="descripcion()" />
    <app-inventario-secciones actual="movimientos" />

    <app-barra-filtros etiqueta="Filtros de movimientos" [conBusqueda]="false" [filtros]="filtrosBarra()" [chipsExtra]="chipsExtra()"
                       (elegir)="elegir($event.clave, $event.valor)" (quitar)="quitar($event)" (limpiar)="limpiar()">
      <app-filtro-fechas [desde]="desde()" [hasta]="hasta()" (cambiar)="desde.set($event.desde); hasta.set($event.hasta)" />
    </app-barra-filtros>

    @if (fase() === 'cargando') {
      <app-esqueleto forma="tabla" [cantidad]="8" etiqueta="Cargando movimientos…" />
    } @else if (fase() === 'error') {
      <app-estado-error titulo="No se pudieron cargar los movimientos" [mensaje]="error()" [ocupado]="cargando()" (reintentar)="cargar()" />
    } @else if (items().length) {
      <div class="superficie-lista">
        <table class="tabla tabla-lista tabla-apilada">
          <thead>
            <tr><th scope="col">Movimiento</th><th scope="col">Insumo</th><th scope="col">Detalle</th><th scope="col">Por</th><th scope="col">Fecha</th></tr>
          </thead>
          <tbody>
            @for (m of items(); track m.id) {
              @let t = texto(m);
              <tr>
                <td>
                  <span class="flex items-center gap-2">
                    <app-icono [nombre]="m.tipo_movimiento" [tamano]="16" class="shrink-0 text-texto-3" />
                    <span class="font-semibold tabular-nums text-texto">{{ t.titulo }}</span>
                  </span>
                </td>
                <td data-etiqueta="Insumo">
                  <span class="min-w-0">
                    <span class="block">{{ m.insumo_nombre }}</span>
                    <span class="block font-mono text-[13px] text-texto-3">{{ m.insumo_codigo }}</span>
                  </span>
                </td>
                <td data-etiqueta="Detalle">{{ t.detalle ?? '—' }}</td>
                <td data-etiqueta="Por">{{ m.por ?? '—' }}</td>
                <td data-etiqueta="Fecha"><time [attr.datetime]="m.created_at">{{ m.created_at | fecha: 'fechaHora' }}</time></td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      <app-paginador [total]="total()" [(pagina)]="pagina" [(porPagina)]="porPagina" nombre="movimiento(s)" />
    } @else {
      @if (cuentaFiltros()) {
        <app-estado-vacio class="tarjeta" variante="sin-resultados" titulo="Nada coincide con los filtros" accion="Limpiar filtros" (accionar)="limpiar()" />
      } @else {
        <app-estado-vacio class="tarjeta" icono="historial" titulo="Aún no hay movimientos"
                          descripcion="Las entradas, salidas y ajustes de insumos aparecerán aquí." />
      }
    }
  `,
})
export class MovimientosInsumosComponent implements OnInit {
  private readonly servicio = inject(InsumosService);
  private readonly inventario = inject(InventarioService);
  private readonly jerarquia = inject(JerarquiaService);
  private readonly ruta = inject(ActivatedRoute);

  protected readonly texto = textoMovimiento;

  protected readonly tipo = signal<TipoMovimiento | null>(null);
  protected readonly areaId = signal<number | null>(null);
  protected readonly activoId = signal<number | null>(null);
  protected readonly atencionId = signal<number | null>(null);
  protected readonly desde = signal<string | null>(null);
  protected readonly hasta = signal<string | null>(null);
  protected readonly pagina = signal(1);
  protected readonly porPagina = signal(20);

  protected readonly items = signal<MovimientoInsumo[]>([]);
  protected readonly total = signal(0);
  protected readonly cargando = signal(false);
  protected readonly error = signal('');
  /** Loading -> error -> empty -> list (estado-carga.ts) */
  protected readonly fase = computed(() => faseCarga({ cargando: this.cargando(), error: this.error(), vacio: !this.items().length }));
  private readonly areas = signal<OpcionBuscador[]>([]);
  private readonly activos = signal<OpcionBuscador[]>([]);

  protected readonly filtrosBarra = computed<FiltroBarra[]>(() => [
    { clave: 'tipo', etiqueta: 'Tipo', valor: this.tipo(), opciones: (Object.keys(NOMBRE_MOVIMIENTO) as TipoMovimiento[]).map((t) => ({ valor: t, texto: NOMBRE_MOVIMIENTO[t] })) },
    { clave: 'area', etiqueta: 'Área', valor: this.areaId(), opciones: this.areas().map((a) => ({ valor: a.id, texto: a.texto })) },
    { clave: 'activo', etiqueta: 'Activo', valor: this.activoId(), opciones: this.activos().map((a) => ({ valor: a.id, texto: a.texto })) },
  ]);
  protected readonly chipsExtra = computed<ChipFiltro[]>(() => [
    ...chipsRango({ desde: this.desde(), hasta: this.hasta() }, fechaActual(environment.zonaHoraria)),
    ...(this.atencionId() !== null ? [{ clave: 'atencion', texto: `Atención #${this.atencionId()}` }] : []),
  ]);
  protected readonly cuentaFiltros = computed(
    () => (this.tipo() ? 1 : 0) + (this.areaId() !== null ? 1 : 0) + (this.activoId() !== null ? 1 : 0) + (this.atencionId() !== null ? 1 : 0)
      + (this.desde() || this.hasta() ? 1 : 0),
  );
  protected readonly descripcion = computed(() => {
    const n = this.total();
    return `Entradas, salidas y ajustes de todos los insumos · ${n} ${n === 1 ? 'movimiento' : 'movimientos'}${this.cuentaFiltros() ? ' con estos filtros' : ''}`;
  });

  constructor() {
    effect(() => {
      this.tipo();
      this.areaId();
      this.activoId();
      this.atencionId();
      this.desde();
      this.hasta();
      untracked(() => this.pagina.set(1));
    });
    effect(() => {
      this.tipo();
      this.areaId();
      this.activoId();
      this.atencionId();
      this.desde();
      this.hasta();
      this.pagina();
      this.porPagina();
      untracked(() => void this.cargar());
    });
  }

  ngOnInit(): void {
    const q = this.ruta.snapshot.queryParamMap;
    this.atencionId.set(idDeRuta(q.get('atencion_id')));
    this.activoId.set(idDeRuta(q.get('activo_id')));
    this.jerarquia.arbol().then((arbol) => this.areas.set(opcionesArea(arbol, true)), () => this.areas.set([]));
    this.inventario.opciones('', 500)
      .then((lista) => this.activos.set(lista.map((a) => ({ id: a.id, texto: a.codigo_activo }))))
      .catch(() => this.activos.set([]));
  }

  protected async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      const pagina = await this.servicio.movimientosGlobales(parametrosMovimientos({
        tipo: this.tipo(), desde: this.desde(), hasta: this.hasta(), areaId: this.areaId(), activoId: this.activoId(), atencionId: this.atencionId(),
        pagina: this.pagina(), porPagina: this.porPagina(),
      }));
      this.items.set(pagina.items);
      this.total.set(pagina.total);
      this.error.set('');
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : String(e));
    } finally {
      this.cargando.set(false);
    }
  }

  protected elegir(clave: string, valor: unknown): void {
    if (clave === 'tipo') this.tipo.set(valor as TipoMovimiento | null);
    else if (clave === 'area') this.areaId.set(valor as number | null);
    else if (clave === 'activo') this.activoId.set(valor as number | null);
  }

  protected quitar(clave: string): void {
    if (clave === 'fecha') {
      this.desde.set(null);
      this.hasta.set(null);
    } else if (clave === 'atencion') {
      this.atencionId.set(null);
    }
  }

  protected limpiar(): void {
    this.tipo.set(null);
    this.areaId.set(null);
    this.activoId.set(null);
    this.atencionId.set(null);
    this.desde.set(null);
    this.hasta.set(null);
  }
}
