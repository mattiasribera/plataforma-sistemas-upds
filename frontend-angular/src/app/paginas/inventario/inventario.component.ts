import { Component, computed, effect, inject, OnInit, signal, untracked, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AccionFila } from '../../compartido/acciones-fila';
import { AccionesFilaComponent } from '../../compartido/acciones-fila.component';
import { FiltroBarra } from '../../compartido/barra-filtros';
import { BarraFiltrosComponent } from '../../compartido/barra-filtros.component';
import { BotonGuardarDirective } from '../../compartido/boton-guardar.directive';
import { OpcionBuscador } from '../../compartido/buscador.component';
import { EstadoChipComponent } from '../../compartido/estado-chip.component';
import { EsqueletoComponent } from '../../compartido/esqueleto.component';
import { faseCarga } from '../../compartido/estado-carga';
import { EstadoErrorComponent } from '../../compartido/estado-error.component';
import { EstadoVacioComponent } from '../../compartido/estado-vacio.component';
import { senalDiferida } from '../../compartido/filtros.component';
import { confirmarGuardado } from '../../compartido/guardado';
import { IconoComponent } from '../../compartido/icono.component';
import { ModalComponent } from '../../compartido/modal.component';
import { PageHeaderComponent } from '../../compartido/page-header.component';
import { PaginadorComponent } from '../../compartido/paginador.component';
import { ResaltarDirective } from '../../compartido/resaltar.directive';
import { ConfirmacionService } from '../../core/confirmacion.service';
import { Activo, EstadoActivo, InventarioService, TipoActivo } from '../../core/inventario.service';
import { JerarquiaService } from '../../core/jerarquia.service';
import { NotificacionesService } from '../../core/notificaciones.service';
import { PermisosService } from '../../core/permisos.service';
import { ResaltadoService } from '../../core/resaltado.service';
import { ActivoFormComponent } from './activo-form.component';
import { ImportarActivosComponent } from './importar-activos.component';
import { InventarioSeccionesComponent } from './inventario-secciones.component';
import {
  BorradorActivo, borradorDe, borradorVacio, cambiosActivo, datosActivo, ESTADOS_ACTIVO, ESTILOS_ESTADO_ACTIVO, NOMBRE_TIPO_ACTIVO,
  opcionesArea, parametrosLista, TIPOS_ACTIVO, validarBorrador,
} from './inventario';

/**
 * Inventario (container): office assets outside the labs (PCs, laptops, printers, projectors,
 * network gear, UPS). Server-side filters and pages; with `editar`: create, edit and delete
 * (only assets without linked tickets or expirations). Each code opens the asset's ficha.
 */
@Component({
  selector: 'app-inventario',
  imports: [RouterLink, PageHeaderComponent, BarraFiltrosComponent, AccionesFilaComponent, EstadoChipComponent, EstadoVacioComponent, EsqueletoComponent, EstadoErrorComponent,
    IconoComponent, ModalComponent, PaginadorComponent, ResaltarDirective, BotonGuardarDirective, ActivoFormComponent, ImportarActivosComponent, InventarioSeccionesComponent],
  template: `
    <app-page-header titulo="Inventario" [descripcion]="descripcion()"
                     [accion]="puedeEditar() ? 'Nuevo activo' : ''" (accionar)="nuevo()">
      @if (puedeEditar()) {
        <button acciones type="button" class="btn-secundario min-h-11" (click)="importando.set(true)">
          <app-icono nombre="subir" [tamano]="16" /> Importar CSV
        </button>
      }
    </app-page-header>
    <app-inventario-secciones actual="equipos" />

    <app-barra-filtros etiqueta="Filtros del inventario" placeholder="Buscar por código, serie, marca, responsable…"
                       [(busqueda)]="busqueda" [filtros]="filtrosBarra()" (elegir)="elegir($event.clave, $event.valor)" (limpiar)="limpiar()" />

    @if (fase() === 'cargando') {
      <app-esqueleto forma="tabla" [cantidad]="8" etiqueta="Cargando inventario…" />
    } @else if (fase() === 'error') {
      <app-estado-error titulo="No se pudo cargar el inventario" [mensaje]="error()" [ocupado]="cargando()" (reintentar)="cargar()" />
    } @else if (items().length) {
      <div class="superficie-lista">
        <table class="tabla tabla-lista tabla-apilada">
          <thead>
            <tr><th scope="col">Código</th><th scope="col">Tipo</th><th scope="col">Área</th><th scope="col">Responsable</th><th scope="col">Estado</th>
              @if (puedeEditar()) { <th scope="col"><span class="sr-only">Acciones</span></th> }</tr>
          </thead>
          <tbody>
            @for (a of items(); track a.id) {
              <tr appResaltar="inventario" [resaltarId]="a.id">
                <td>
                  <span class="min-w-0">
                    <a class="toque block font-mono font-semibold text-acento-texto hover:underline" [routerLink]="['/inventario/activos', a.id]">{{ a.codigo_activo }}</a>
                    @if (a.marca || a.modelo) { <span class="block text-[13px] text-texto-3">{{ marcaModelo(a) }}</span> }
                  </span>
                </td>
                <td data-etiqueta="Tipo">{{ nombreTipo[a.tipo] }}</td>
                <td data-etiqueta="Área">
                  <span class="min-w-0">
                    <span class="block">{{ a.area_nombre }}</span>
                    @if (a.ubicacion) { <span class="block text-[13px] text-texto-3">{{ a.ubicacion }}</span> }
                  </span>
                </td>
                <td data-etiqueta="Responsable">{{ a.responsable ?? '—' }}</td>
                <td data-etiqueta="Estado"><app-estado-chip [estado]="a.estado" [mapa]="estilos" /></td>
                @if (puedeEditar()) {
                  <td class="celda-acciones">
                    <app-acciones-fila [acciones]="acciones" [nombre]="a.codigo_activo" (elegir)="accion($event, a)" />
                  </td>
                }
              </tr>
            }
          </tbody>
        </table>
      </div>
      <app-paginador [total]="total()" [(pagina)]="pagina" [(porPagina)]="porPagina" nombre="activo(s)" />
    } @else {
      @if (cuentaFiltros()) {
        <app-estado-vacio class="tarjeta" variante="sin-resultados" titulo="Nada coincide con los filtros"
                          accion="Limpiar filtros" (accionar)="limpiar()" />
      } @else {
        <app-estado-vacio class="tarjeta" icono="inventario" titulo="Aún no hay activos registrados"
                          [descripcion]="puedeEditar() ? 'Registra PCs, impresoras, proyectores o equipos de red de las oficinas, o impórtalos desde un CSV.' : 'Cuando se registren, aparecerán aquí.'"
                          [accion]="puedeEditar() ? 'Nuevo activo' : ''" (accionar)="nuevo()" />
      }
    }

    <app-modal [abierto]="!!borrador()" [titulo]="editando() ? 'Editar activo' : 'Nuevo activo'" ancho="lg" (cerrar)="cerrarForm()">
      @if (borrador(); as b) {
        <app-activo-form [borrador]="b" [areas]="areasActivas()" (guardar)="guardar()" />
      }
      <ng-container pie>
        <button class="btn-secundario" (click)="cerrarForm()">Cancelar</button>
        <button class="btn-primario" type="submit" form="form-activo" [disabled]="guardando()" [appBotonGuardar]="guardando()" [guardado]="guardado()">Guardar</button>
      </ng-container>
    </app-modal>

    <app-modal [abierto]="importando()" titulo="Importar activos desde CSV" ancho="lg" (cerrar)="importando.set(false)">
      @if (importando()) { <app-importar-activos (importado)="alImportar()" /> }
      <ng-container pie>
        <button class="btn-secundario" (click)="importando.set(false)">Cerrar</button>
        <button class="btn-primario" type="button" [disabled]="!importador()?.listo()" (click)="importador()?.importar()">
          Importar {{ importador()?.reporte()?.validas ?? '' }} activos
        </button>
      </ng-container>
    </app-modal>
  `,
})
export class InventarioComponent implements OnInit {
  private readonly servicio = inject(InventarioService);
  private readonly jerarquia = inject(JerarquiaService);
  private readonly permisos = inject(PermisosService);
  private readonly notificaciones = inject(NotificacionesService);
  private readonly confirmacion = inject(ConfirmacionService);
  private readonly resaltado = inject(ResaltadoService);

  protected readonly nombreTipo = NOMBRE_TIPO_ACTIVO;
  protected readonly estilos = ESTILOS_ESTADO_ACTIVO;
  protected readonly puedeEditar = computed(() => this.permisos.puedeEditar('inventario'));

  protected readonly busqueda = signal('');
  private readonly busquedaDiferida = senalDiferida(this.busqueda);
  protected readonly tipo = signal<TipoActivo | null>(null);
  protected readonly estado = signal<EstadoActivo | null>(null);
  protected readonly areaId = signal<number | null>(null);
  protected readonly pagina = signal(1);
  protected readonly porPagina = signal(20);

  protected readonly items = signal<Activo[]>([]);
  protected readonly total = signal(0);
  protected readonly cargando = signal(false);
  protected readonly error = signal('');
  /** Loading -> error -> empty -> list (estado-carga.ts) */
  protected readonly fase = computed(() => faseCarga({ cargando: this.cargando(), error: this.error(), vacio: !this.items().length }));
  private readonly areas = signal<OpcionBuscador[]>([]);
  protected readonly areasActivas = signal<OpcionBuscador[]>([]);

  protected readonly borrador = signal<BorradorActivo | null>(null);
  private readonly original = signal<Activo | null>(null);
  protected readonly editando = computed(() => this.original() !== null);
  protected readonly guardando = signal(false);
  protected readonly guardado = signal(false);
  protected readonly importando = signal(false);
  protected readonly importador = viewChild(ImportarActivosComponent);

  protected readonly acciones: AccionFila[] = [
    { clave: 'editar', texto: 'Editar', icono: 'editar' },
    { clave: 'eliminar', texto: 'Eliminar', icono: 'eliminar', peligro: true },
  ];

  protected readonly filtrosBarra = computed<FiltroBarra[]>(() => [
    { clave: 'tipo', etiqueta: 'Tipo', valor: this.tipo(), opciones: TIPOS_ACTIVO.map((t) => ({ valor: t.valor, texto: t.texto })) },
    { clave: 'estado', etiqueta: 'Estado', valor: this.estado(), opciones: ESTADOS_ACTIVO.map((e) => ({ valor: e.valor, texto: e.texto })) },
    { clave: 'area', etiqueta: 'Área', valor: this.areaId(), opciones: this.areas().map((a) => ({ valor: a.id, texto: a.texto })) },
  ]);

  protected readonly cuentaFiltros = computed(
    () => (this.busqueda().trim() ? 1 : 0) + (this.tipo() ? 1 : 0) + (this.estado() ? 1 : 0) + (this.areaId() !== null ? 1 : 0),
  );

  protected readonly descripcion = computed(() => {
    const n = this.total();
    return `Equipos de oficina por área · ${n} ${n === 1 ? 'activo' : 'activos'}${this.cuentaFiltros() ? ' con estos filtros' : ''}`;
  });

  constructor() {
    // A new filter goes back to page 1; any change reloads
    effect(() => {
      this.busquedaDiferida();
      this.tipo();
      this.estado();
      this.areaId();
      untracked(() => this.pagina.set(1));
    });
    effect(() => {
      this.busquedaDiferida();
      this.tipo();
      this.estado();
      this.areaId();
      this.pagina();
      this.porPagina();
      untracked(() => void this.cargar());
    });
  }

  ngOnInit(): void {
    this.jerarquia.arbol().then((arbol) => {
      this.areas.set(opcionesArea(arbol, true));
      this.areasActivas.set(opcionesArea(arbol));
    }).catch(() => this.areas.set([]));
  }

  protected async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      const pagina = await this.servicio.listar(parametrosLista({
        texto: this.busquedaDiferida(), tipo: this.tipo(), estado: this.estado(), areaId: this.areaId(),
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
    if (clave === 'tipo') this.tipo.set(valor as TipoActivo | null);
    else if (clave === 'estado') this.estado.set(valor as EstadoActivo | null);
    else if (clave === 'area') this.areaId.set(valor as number | null);
  }

  protected limpiar(): void {
    this.busqueda.set('');
    this.tipo.set(null);
    this.estado.set(null);
    this.areaId.set(null);
  }

  protected marcaModelo(a: Activo): string {
    return [a.marca, a.modelo].filter(Boolean).join(' ');
  }

  protected accion(clave: string, a: Activo): void {
    if (clave === 'editar') this.editar(a);
    else if (clave === 'eliminar') void this.eliminar(a);
  }

  protected nuevo(): void {
    this.original.set(null);
    this.borrador.set({ ...borradorVacio(), tipo: this.tipo() ?? 'pc', area_id: this.areaId() });
  }

  protected editar(a: Activo): void {
    this.original.set(a);
    this.borrador.set(borradorDe(a));
  }

  protected cerrarForm(): void {
    this.borrador.set(null);
    this.original.set(null);
  }

  protected async guardar(): Promise<void> {
    const b = this.borrador();
    if (!b) return;
    const problema = validarBorrador(b);
    if (problema) return this.notificaciones.aviso(problema);
    const datos = datosActivo(b);
    const original = this.original();
    this.guardando.set(true);
    try {
      const guardado = original ? await this.servicio.actualizar(original.id, cambiosActivo(original, datos)) : await this.servicio.crear(datos);
      this.notificaciones.exito(original ? 'Activo guardado.' : 'Activo registrado.');
      await confirmarGuardado(this.guardado);
      this.cerrarForm();
      await this.cargar();
      this.resaltado.marcar('inventario', guardado.id);
    } catch (e) {
      this.notificaciones.error(e, 'No se guardó el activo');
    } finally {
      this.guardando.set(false);
    }
  }

  protected alImportar(): void {
    this.importando.set(false);
    this.limpiar();
    void this.cargar();
  }

  protected async eliminar(a: Activo): Promise<void> {
    const ok = await this.confirmacion.pedir({
      titulo: 'Eliminar activo',
      mensaje: `"${a.codigo_activo}" y su historial se eliminan. Si ya no se usa, mejor cámbialo a estado «De baja».`,
    });
    if (!ok) return;
    try {
      await this.servicio.eliminar(a.id);
      this.notificaciones.exito('Activo eliminado.');
      await this.cargar();
    } catch (e) {
      this.notificaciones.error(e, 'No se eliminó el activo');
    }
  }
}
