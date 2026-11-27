import { Component, computed, effect, inject, OnInit, signal, untracked } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { environment } from '../../../environments/environment';
import { AccionFila } from '../../compartido/acciones-fila';
import { AccionesFilaComponent } from '../../compartido/acciones-fila.component';
import { ChipFiltro, FiltroBarra, InterruptorBarra } from '../../compartido/barra-filtros';
import { BarraFiltrosComponent } from '../../compartido/barra-filtros.component';
import { BotonGuardarDirective } from '../../compartido/boton-guardar.directive';
import { OpcionBuscador } from '../../compartido/buscador.component';
import { EstadoChipComponent } from '../../compartido/estado-chip.component';
import { EsqueletoComponent } from '../../compartido/esqueleto.component';
import { faseCarga } from '../../compartido/estado-carga';
import { EstadoErrorComponent } from '../../compartido/estado-error.component';
import { EstadoVacioComponent } from '../../compartido/estado-vacio.component';
import { FechaPipe } from '../../compartido/fecha.pipe';
import { FiltroFechasComponent } from '../../compartido/filtro-fechas.component';
import { senalDiferida } from '../../compartido/filtros.component';
import { confirmarGuardado } from '../../compartido/guardado';
import { IconoComponent } from '../../compartido/icono.component';
import { ModalComponent } from '../../compartido/modal.component';
import { PageHeaderComponent } from '../../compartido/page-header.component';
import { PaginadorComponent } from '../../compartido/paginador.component';
import { chipsRango } from '../../compartido/rango-fechas';
import { ResaltarDirective } from '../../compartido/resaltar.directive';
import { ConfirmacionService } from '../../core/confirmacion.service';
import { fechaActual } from '../../core/fechas';
import { Insumo, InsumosService, MovimientoInsumo, TipoInsumo, TipoMovimiento } from '../../core/insumos.service';
import { InventarioService } from '../../core/inventario.service';
import { JerarquiaService } from '../../core/jerarquia.service';
import { NotificacionesService } from '../../core/notificaciones.service';
import { PermisosService } from '../../core/permisos.service';
import { ResaltadoService } from '../../core/resaltado.service';
import { InsumoFormComponent } from './insumo-form.component';
import {
  BorradorInsumo, BorradorMovimiento, borradorDeInsumo, borradorMovimiento, borradorVacioInsumo, cambiosInsumo, cantidadConUnidad, datosInsumo,
  claveStock, ESTILOS_STOCK, MOVIMIENTO_REGISTRADO, NOMBRE_MOVIMIENTO, NOMBRE_TIPO_INSUMO, parametrosInsumos, payloadMovimiento, textoMovimiento, TIPOS_INSUMO, validarBorradorInsumo,
  validarMovimiento,
} from './insumos';
import { opcionesArea } from './inventario';
import { InventarioSeccionesComponent } from './inventario-secciones.component';
import { MovimientoFormComponent } from './movimiento-form.component';

const POR_PAGINA_HISTORIAL = 20;

/**
 * Insumos (container): consumables and spare parts with their stock. Filters by tipo, text,
 * "Solo bajo mínimo" (deep link `?bajo_minimo=1`, the low-stock aviso) and inactive ones. With
 * `editar`: create/edit/delete (only without movements) and quick movements per row (entrada,
 * salida, ajuste with motivo). "Movimientos" opens the ledger of one insumo (filters: tipo, dates).
 */
@Component({
  selector: 'app-insumos',
  imports: [PageHeaderComponent, InventarioSeccionesComponent, BarraFiltrosComponent, AccionesFilaComponent, EstadoChipComponent, EstadoVacioComponent, EsqueletoComponent, EstadoErrorComponent,
    FechaPipe, FiltroFechasComponent, IconoComponent, ModalComponent, PaginadorComponent, ResaltarDirective, BotonGuardarDirective, InsumoFormComponent, MovimientoFormComponent],
  template: `
    <app-page-header titulo="Insumos" [descripcion]="descripcion()" [accion]="puedeEditar() ? 'Nuevo insumo' : ''" (accionar)="nuevo()" />
    <app-inventario-secciones actual="insumos" />

    <app-barra-filtros etiqueta="Filtros de insumos" placeholder="Buscar por código, nombre o equipo compatible…"
                       [(busqueda)]="busqueda" [filtros]="filtrosBarra()" [interruptores]="interruptores()"
                       (elegir)="tipo.set($any($event.valor))" (alternar)="alternar($event)" (limpiar)="limpiar()" />

    @if (fase() === 'cargando') {
      <app-esqueleto forma="tabla" [cantidad]="8" etiqueta="Cargando insumos…" />
    } @else if (fase() === 'error') {
      <app-estado-error titulo="No se pudieron cargar los insumos" [mensaje]="error()" [ocupado]="cargando()" (reintentar)="cargar()" />
    } @else if (items().length) {
      <div class="superficie-lista">
        <table class="tabla tabla-lista tabla-apilada">
          <thead>
            <tr><th scope="col">Insumo</th><th scope="col">Tipo</th><th scope="col">Stock</th><th scope="col">Mínimo</th><th scope="col">Estado</th>
              <th scope="col"><span class="sr-only">Acciones</span></th></tr>
          </thead>
          <tbody>
            @for (i of items(); track i.id) {
              <tr appResaltar="insumos" [resaltarId]="i.id">
                <td>
                  <span class="min-w-0">
                    <span class="block font-semibold text-texto">{{ i.nombre }}</span>
                    <span class="block font-mono text-[13px] text-texto-3">{{ i.codigo }}@if (i.compatible_con) { · {{ i.compatible_con }} }</span>
                  </span>
                </td>
                <td data-etiqueta="Tipo">{{ nombreTipo[i.tipo] }}</td>
                <td data-etiqueta="Stock"><span class="font-semibold tabular-nums">{{ conUnidad(i.stock, i) }}</span></td>
                <td data-etiqueta="Mínimo" class="tabular-nums">{{ i.stock_minimo || '—' }}</td>
                <td data-etiqueta="Estado"><app-estado-chip [estado]="claveStock(i)" [mapa]="estilosStock" /></td>
                <td class="celda-acciones">
                  <app-acciones-fila [acciones]="puedeEditar() && i.activo ? accionesEditor : accionesLectura" [nombre]="i.nombre" (elegir)="accion($event, i)" />
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      <app-paginador [total]="total()" [(pagina)]="pagina" [(porPagina)]="porPagina" nombre="insumo(s)" />
    } @else {
      @if (cuentaFiltros()) {
        <app-estado-vacio class="tarjeta" variante="sin-resultados" titulo="Nada coincide con los filtros" accion="Limpiar filtros" (accionar)="limpiar()" />
      } @else {
        <app-estado-vacio class="tarjeta" icono="insumo" titulo="Aún no hay insumos registrados"
                          [descripcion]="puedeEditar() ? 'Registra tóneres, cables, repuestos y periféricos con su stock mínimo.' : 'Cuando se registren, aparecerán aquí.'"
                          [accion]="puedeEditar() ? 'Nuevo insumo' : ''" (accionar)="nuevo()" />
      }
    }

    <app-modal [abierto]="!!borrador()" [titulo]="original() ? 'Editar insumo' : 'Nuevo insumo'" ancho="lg" (cerrar)="cerrarForm()">
      @if (borrador(); as b) { <app-insumo-form [borrador]="b" [editando]="!!original()" (guardar)="guardar()" /> }
      <ng-container pie>
        <button class="btn-secundario" (click)="cerrarForm()">Cancelar</button>
        <button class="btn-primario" type="submit" form="form-insumo" [disabled]="guardando()" [appBotonGuardar]="guardando()" [guardado]="guardado()">Guardar</button>
      </ng-container>
    </app-modal>

    <app-modal [abierto]="!!movimiento()" [titulo]="tituloMovimiento()" (cerrar)="cerrarMovimiento()">
      @if (movimiento(); as m) {
        <app-movimiento-form [borrador]="m.borrador" [insumo]="m.insumo" [areas]="areas()" [activos]="activos()" (guardar)="guardarMovimiento()" />
      }
      <ng-container pie>
        <button class="btn-secundario" (click)="cerrarMovimiento()">Cancelar</button>
        <button class="btn-primario" type="submit" form="form-movimiento" [disabled]="guardando()" [appBotonGuardar]="guardando()" [guardado]="guardado()">
          Registrar
        </button>
      </ng-container>
    </app-modal>

    <app-modal [abierto]="!!historial()" [titulo]="'Movimientos: ' + (historial()?.nombre ?? '')" ancho="lg" (cerrar)="historial.set(null)">
      @if (historial(); as h) {
        <p class="mb-3 text-sm text-texto-2">Stock actual: <b class="text-texto">{{ conUnidad(h.stock, h) }}</b>
          @if (h.stock_minimo) { · mínimo {{ h.stock_minimo }} }</p>
        <app-barra-filtros etiqueta="Filtros del historial" [conBusqueda]="false" [filtros]="filtrosHistorial()" [chipsExtra]="chipsHistorial()"
                           (elegir)="elegirTipoHistorial($any($event.valor))" (quitar)="fechasHistorial(null, null)" (limpiar)="limpiarHistorial()">
          <app-filtro-fechas [desde]="desdeHistorial()" [hasta]="hastaHistorial()" (cambiar)="fechasHistorial($event.desde, $event.hasta)" />
        </app-barra-filtros>
        <ol class="space-y-2">
          @for (m of movimientos(); track m.id) {
            @let t = texto(m);
            <li class="tarjeta flex gap-3 p-3">
              <app-icono [nombre]="m.tipo_movimiento" [tamano]="18" class="mt-0.5 shrink-0 text-texto-3" />
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-baseline justify-between gap-2">
                  <p class="text-sm font-semibold text-texto">{{ t.titulo }}</p>
                  <time class="text-xs text-texto-3" [attr.datetime]="m.created_at">{{ m.created_at | fecha: 'fechaHora' }}</time>
                </div>
                @if (t.detalle) { <p class="mt-0.5 text-sm text-texto-2">{{ t.detalle }}</p> }
                @if (m.por) { <p class="mt-0.5 text-xs text-texto-3">{{ m.por }}</p> }
              </div>
            </li>
          } @empty {
            @if (!cargandoHistorial()) {
              @if (tipoHistorial() || desdeHistorial() || hastaHistorial()) {
                <app-estado-vacio variante="sin-resultados" titulo="Nada coincide con los filtros" accion="Limpiar filtros" (accionar)="limpiarHistorial()" />
              } @else {
                <app-estado-vacio titulo="Sin movimientos todavía" descripcion="Registra una entrada para empezar a contar el stock." />
              }
            }
          }
        </ol>
        @if (movimientos().length < totalMovimientos()) {
          <button type="button" class="btn-secundario mt-3 min-h-11 w-full" [disabled]="cargandoHistorial()" (click)="masMovimientos()">Más antiguos</button>
        }
      }
      <ng-container pie><button class="btn-secundario" (click)="historial.set(null)">Cerrar</button></ng-container>
    </app-modal>
  `,
})
export class InsumosComponent implements OnInit {
  private readonly servicio = inject(InsumosService);
  private readonly inventario = inject(InventarioService);
  private readonly jerarquia = inject(JerarquiaService);
  private readonly permisos = inject(PermisosService);
  private readonly notificaciones = inject(NotificacionesService);
  private readonly confirmacion = inject(ConfirmacionService);
  private readonly resaltado = inject(ResaltadoService);
  private readonly ruta = inject(ActivatedRoute);

  protected readonly nombreTipo = NOMBRE_TIPO_INSUMO;
  protected readonly claveStock = claveStock;
  protected readonly estilosStock = ESTILOS_STOCK;
  protected readonly texto = textoMovimiento;
  protected readonly puedeEditar = computed(() => this.permisos.puedeEditar('inventario'));

  protected readonly busqueda = signal('');
  private readonly busquedaDiferida = senalDiferida(this.busqueda);
  protected readonly tipo = signal<TipoInsumo | null>(null);
  protected readonly bajoMinimo = signal(false);
  protected readonly inactivos = signal(false);
  protected readonly pagina = signal(1);
  protected readonly porPagina = signal(20);

  protected readonly items = signal<Insumo[]>([]);
  protected readonly total = signal(0);
  protected readonly cargando = signal(false);
  protected readonly error = signal('');
  /** Loading -> error -> empty -> list (estado-carga.ts) */
  protected readonly fase = computed(() => faseCarga({ cargando: this.cargando(), error: this.error(), vacio: !this.items().length }));
  protected readonly areas = signal<OpcionBuscador[]>([]);
  protected readonly activos = signal<OpcionBuscador[]>([]);

  protected readonly borrador = signal<BorradorInsumo | null>(null);
  protected readonly original = signal<Insumo | null>(null);
  protected readonly guardando = signal(false);
  protected readonly guardado = signal(false);
  protected readonly movimiento = signal<{ insumo: Insumo; borrador: BorradorMovimiento } | null>(null);
  protected readonly historial = signal<Insumo | null>(null);
  protected readonly movimientos = signal<MovimientoInsumo[]>([]);
  protected readonly totalMovimientos = signal(0);
  protected readonly cargandoHistorial = signal(false);
  protected readonly tipoHistorial = signal<TipoMovimiento | null>(null);
  protected readonly desdeHistorial = signal<string | null>(null);
  protected readonly hastaHistorial = signal<string | null>(null);
  protected readonly filtrosHistorial = computed<FiltroBarra[]>(() => [{
    clave: 'tipo', etiqueta: 'Tipo', valor: this.tipoHistorial(),
    opciones: (Object.keys(NOMBRE_MOVIMIENTO) as TipoMovimiento[]).map((t) => ({ valor: t, texto: NOMBRE_MOVIMIENTO[t] })),
  }]);
  protected readonly chipsHistorial = computed<ChipFiltro[]>(() =>
    chipsRango({ desde: this.desdeHistorial(), hasta: this.hastaHistorial() }, fechaActual(environment.zonaHoraria)));

  protected readonly accionesLectura: AccionFila[] = [{ clave: 'historial', texto: 'Movimientos', icono: 'historial' }];
  protected readonly accionesEditor: AccionFila[] = [
    { clave: 'entrada', texto: 'Entrada', icono: 'entrada' },
    { clave: 'salida', texto: 'Salida', icono: 'salida' },
    { clave: 'ajuste', texto: 'Ajuste', icono: 'ajuste' },
    ...this.accionesLectura,
    { clave: 'editar', texto: 'Editar', icono: 'editar' },
    { clave: 'eliminar', texto: 'Eliminar', icono: 'eliminar', peligro: true },
  ];

  protected readonly filtrosBarra = computed<FiltroBarra[]>(() => [
    { clave: 'tipo', etiqueta: 'Tipo', valor: this.tipo(), opciones: TIPOS_INSUMO.map((t) => ({ valor: t.valor, texto: t.texto })) },
  ]);
  protected readonly interruptores = computed<InterruptorBarra[]>(() => [
    { clave: 'bajo', etiqueta: 'Solo bajo mínimo', activo: this.bajoMinimo(), icono: 'alerta' },
    { clave: 'inactivos', etiqueta: 'Inactivos', activo: this.inactivos(), chip: 'Con inactivos' },
  ]);
  protected readonly cuentaFiltros = computed(
    () => (this.busqueda().trim() ? 1 : 0) + (this.tipo() ? 1 : 0) + (this.bajoMinimo() ? 1 : 0) + (this.inactivos() ? 1 : 0),
  );
  protected readonly descripcion = computed(() => {
    const n = this.total();
    return `Tóneres, cables y repuestos con su stock · ${n} ${n === 1 ? 'insumo' : 'insumos'}${this.cuentaFiltros() ? ' con estos filtros' : ''}`;
  });
  protected readonly tituloMovimiento = computed(() => {
    const m = this.movimiento();
    return m ? `${NOMBRE_MOVIMIENTO[m.borrador.tipo]} de insumo` : '';
  });

  constructor() {
    effect(() => {
      this.busquedaDiferida();
      this.tipo();
      this.bajoMinimo();
      this.inactivos();
      untracked(() => this.pagina.set(1));
    });
    effect(() => {
      this.busquedaDiferida();
      this.tipo();
      this.bajoMinimo();
      this.inactivos();
      this.pagina();
      this.porPagina();
      untracked(() => void this.cargar());
    });
  }

  ngOnInit(): void {
    // Deep link of the low-stock aviso and the Centro de control tile
    const bajo = this.ruta.snapshot.queryParamMap.get('bajo_minimo');
    if (bajo === '1' || bajo === 'true') this.bajoMinimo.set(true);
    if (!this.puedeEditar()) return;
    this.jerarquia.arbol().then((arbol) => this.areas.set(opcionesArea(arbol))).catch(() => this.areas.set([]));
    this.inventario.opciones('', 500)
      .then((lista) => this.activos.set(lista.map((a) => ({ id: a.id, texto: a.codigo_activo, subtexto: [a.marca, a.modelo, a.area_nombre].filter(Boolean).join(' · ') }))))
      .catch(() => this.activos.set([]));
  }

  protected async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      const pagina = await this.servicio.listar(parametrosInsumos({
        texto: this.busquedaDiferida(), tipo: this.tipo(), bajoMinimo: this.bajoMinimo(), inactivos: this.inactivos(),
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

  protected conUnidad(n: number, i: Pick<Insumo, 'unidad'>): string {
    return cantidadConUnidad(n, i.unidad);
  }

  protected alternar(clave: string): void {
    if (clave === 'bajo') this.bajoMinimo.set(!this.bajoMinimo());
    else if (clave === 'inactivos') this.inactivos.set(!this.inactivos());
  }

  protected limpiar(): void {
    this.busqueda.set('');
    this.tipo.set(null);
    this.bajoMinimo.set(false);
    this.inactivos.set(false);
  }

  protected accion(clave: string, i: Insumo): void {
    if (clave === 'entrada' || clave === 'salida' || clave === 'ajuste') this.mover(i, clave);
    else if (clave === 'historial') void this.abrirHistorial(i);
    else if (clave === 'editar') this.editar(i);
    else if (clave === 'eliminar') void this.eliminar(i);
  }

  // --- catalogue ------------------------------------------------------------------------

  protected nuevo(): void {
    this.original.set(null);
    this.borrador.set({ ...borradorVacioInsumo(), tipo: this.tipo() ?? 'toner' });
  }

  protected editar(i: Insumo): void {
    this.original.set(i);
    this.borrador.set(borradorDeInsumo(i));
  }

  protected cerrarForm(): void {
    this.borrador.set(null);
    this.original.set(null);
  }

  protected async guardar(): Promise<void> {
    const b = this.borrador();
    if (!b) return;
    const problema = validarBorradorInsumo(b);
    if (problema) return this.notificaciones.aviso(problema);
    const datos = datosInsumo(b);
    const original = this.original();
    this.guardando.set(true);
    try {
      const guardado = original ? await this.servicio.actualizar(original.id, cambiosInsumo(original, datos)) : await this.servicio.crear(datos);
      this.notificaciones.exito(original ? 'Insumo guardado.' : 'Insumo registrado.');
      await confirmarGuardado(this.guardado);
      this.cerrarForm();
      await this.cargar();
      this.resaltado.marcar('insumos', guardado.id);
    } catch (e) {
      this.notificaciones.error(e, 'No se guardó el insumo');
    } finally {
      this.guardando.set(false);
    }
  }

  protected async eliminar(i: Insumo): Promise<void> {
    const ok = await this.confirmacion.pedir({
      titulo: 'Eliminar insumo',
      mensaje: `"${i.nombre}" se elimina del catálogo. Si ya tiene movimientos, desactívalo desde Editar.`,
    });
    if (!ok) return;
    try {
      await this.servicio.eliminar(i.id);
      this.notificaciones.exito('Insumo eliminado.');
      await this.cargar();
    } catch (e) {
      this.notificaciones.error(e, 'No se eliminó el insumo');
    }
  }

  // --- movements ------------------------------------------------------------------------

  protected mover(i: Insumo, tipo: TipoMovimiento): void {
    this.movimiento.set({ insumo: i, borrador: borradorMovimiento(tipo) });
  }

  protected cerrarMovimiento(): void {
    this.movimiento.set(null);
  }

  protected async guardarMovimiento(): Promise<void> {
    const m = this.movimiento();
    if (!m) return;
    const problema = validarMovimiento(m.borrador, m.insumo);
    if (problema) return this.notificaciones.aviso(problema);
    this.guardando.set(true);
    try {
      const r = await this.servicio.registrarMovimiento(m.insumo.id, payloadMovimiento(m.borrador));
      this.notificaciones.exito(`${MOVIMIENTO_REGISTRADO[m.borrador.tipo]}. Stock: ${cantidadConUnidad(r.stock, m.insumo.unidad)}.`);
      await confirmarGuardado(this.guardado);
      this.cerrarMovimiento();
      await this.cargar();
      this.resaltado.marcar('insumos', m.insumo.id);
    } catch (e) {
      this.notificaciones.error(e, 'No se registró el movimiento');
    } finally {
      this.guardando.set(false);
    }
  }

  protected async abrirHistorial(i: Insumo): Promise<void> {
    this.historial.set(i);
    this.tipoHistorial.set(null);
    this.desdeHistorial.set(null);
    this.hastaHistorial.set(null);
    await this.recargarHistorial();
  }

  protected elegirTipoHistorial(tipo: TipoMovimiento | null): void {
    this.tipoHistorial.set(tipo);
    void this.recargarHistorial();
  }

  protected fechasHistorial(desde: string | null, hasta: string | null): void {
    this.desdeHistorial.set(desde);
    this.hastaHistorial.set(hasta);
    void this.recargarHistorial();
  }

  protected limpiarHistorial(): void {
    this.tipoHistorial.set(null);
    this.fechasHistorial(null, null);
  }

  private async recargarHistorial(): Promise<void> {
    this.movimientos.set([]);
    this.totalMovimientos.set(0);
    await this.cargarMovimientos(1);
  }

  protected masMovimientos(): void {
    void this.cargarMovimientos(Math.floor(this.movimientos().length / POR_PAGINA_HISTORIAL) + 1);
  }

  private async cargarMovimientos(pagina: number): Promise<void> {
    const i = this.historial();
    if (!i) return;
    this.cargandoHistorial.set(true);
    try {
      const r = await this.servicio.movimientos(i.id, pagina, POR_PAGINA_HISTORIAL, {
        tipo: this.tipoHistorial(), desde: this.desdeHistorial(), hasta: this.hastaHistorial(),
      });
      this.movimientos.update((previos) => (pagina === 1 ? r.items : [...previos, ...r.items]));
      this.totalMovimientos.set(r.total);
    } catch (e) {
      this.notificaciones.error(e, 'No se cargaron los movimientos');
    } finally {
      this.cargandoHistorial.set(false);
    }
  }
}
