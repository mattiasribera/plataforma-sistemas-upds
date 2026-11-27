import { Component, computed, effect, inject, OnInit, signal, untracked } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { environment } from '../../../environments/environment';
import { AccionFila } from '../../compartido/acciones-fila';
import { AccionesFilaComponent } from '../../compartido/acciones-fila.component';
import { ChipFiltro, FiltroBarra } from '../../compartido/barra-filtros';
import { BarraFiltrosComponent } from '../../compartido/barra-filtros.component';
import { BotonGuardarDirective } from '../../compartido/boton-guardar.directive';
import { OpcionBuscador } from '../../compartido/buscador.component';
import { EstadoChipComponent } from '../../compartido/estado-chip.component';
import { EstadoVacioComponent } from '../../compartido/estado-vacio.component';
import { FechaPipe } from '../../compartido/fecha.pipe';
import { FiltroFechasComponent } from '../../compartido/filtro-fechas.component';
import { senalDiferida } from '../../compartido/filtros.component';
import { ModalComponent } from '../../compartido/modal.component';
import { PageHeaderComponent } from '../../compartido/page-header.component';
import { PaginadorComponent } from '../../compartido/paginador.component';
import { chipsRango } from '../../compartido/rango-fechas';
import { Acta, ActasService, EstadoActa, TipoActa } from '../../core/actas.service';
import { ConfirmacionService } from '../../core/confirmacion.service';
import { descargarBlob } from '../../core/exportar';
import { fechaActual } from '../../core/fechas';
import { InsumosService } from '../../core/insumos.service';
import { JerarquiaService } from '../../core/jerarquia.service';
import { NotificacionesService } from '../../core/notificaciones.service';
import { PermisosService } from '../../core/permisos.service';
import { opcionesArea } from '../inventario/inventario';
import { ActaFormComponent, cargarDatosFormActa, DatosFormActa } from './acta-form.component';
import {
  BorradorActa, borradorVacioActa, ESTADOS_ACTA, ESTILOS_ESTADO_ACTA, ESTILOS_TIPO_ACTA, nombrePdf, parametrosActas, payloadNuevaActa,
  textosActa, TIPOS_ACTA, validarBorradorActa,
} from './actas';

/**
 * Actas (container, `/actas`): deliveries of office assets and insumos to an área, and returns /
 * withdrawals of equipment (tipo devolución). Server-side filters (tipo, estado, área, text, La Paz
 * dates) and pages; with `editar`: new borrador (then it opens its detail to review and emit it).
 */
@Component({
  selector: 'app-actas',
  imports: [RouterLink, PageHeaderComponent, BarraFiltrosComponent, FiltroFechasComponent, AccionesFilaComponent, EstadoChipComponent,
    EstadoVacioComponent, FechaPipe, ModalComponent, PaginadorComponent, BotonGuardarDirective, ActaFormComponent],
  template: `
    <app-page-header titulo="Actas de entrega y devolución" [descripcion]="descripcion()"
                     [accion]="puedeEditar() ? 'Nueva acta' : ''" (accionar)="nueva()" />

    <app-barra-filtros etiqueta="Filtros de las actas" placeholder="Buscar por número, receptor o CI…"
                       [(busqueda)]="busqueda" [filtros]="filtrosBarra()" [chipsExtra]="chipsFechas()"
                       (elegir)="elegir($event.clave, $event.valor)" (quitar)="quitarFecha($event)" (limpiar)="limpiar()">
      <app-filtro-fechas [desde]="desde()" [hasta]="hasta()" (cambiar)="desde.set($event.desde); hasta.set($event.hasta)" />
    </app-barra-filtros>

    @if (error()) {
      <div class="tarjeta mb-4 border-critico-punto bg-critico-fondo p-4 text-sm text-critico-texto" role="alert">
        No se pudieron cargar las actas: {{ error() }}
        <button class="btn-secundario btn-sm ml-2" (click)="cargar()">Reintentar</button>
      </div>
    }

    @if (items().length) {
      <div class="superficie-lista">
        <table class="tabla tabla-lista tabla-apilada">
          <thead>
            <tr><th scope="col">Acta</th><th scope="col">Área</th><th scope="col">Persona</th><th scope="col">Fecha</th><th scope="col">Estado</th>
              <th scope="col"><span class="sr-only">Acciones</span></th></tr>
          </thead>
          <tbody>
            @for (a of items(); track a.id) {
              <tr>
                <td>
                  <span class="min-w-0">
                    <a class="toque block font-mono font-semibold text-acento-texto hover:underline" [routerLink]="['/actas', a.id]">{{ a.numero ?? 'Borrador #' + a.id }}</a>
                    <span class="mt-0.5 flex flex-wrap items-center gap-1.5 text-[13px] text-texto-3">
                      <app-estado-chip [estado]="a.tipo" [mapa]="estilosTipo" />
                      {{ a.total_items }} {{ a.total_items === 1 ? 'línea' : 'líneas' }}
                    </span>
                  </span>
                </td>
                <td data-etiqueta="Área">{{ a.area_nombre }}</td>
                <td [attr.data-etiqueta]="textos(a).persona">
                  <span class="min-w-0">
                    <span class="block">{{ a.receptor_nombre }}</span>
                    <span class="sr-only"> ({{ textos(a).persona }})</span>
                    @if (a.receptor_cargo) { <span class="block text-[13px] text-texto-3">{{ a.receptor_cargo }}</span> }
                  </span>
                </td>
                <td data-etiqueta="Fecha">{{ (a.emitida_en ?? a.created_at) | fecha }}</td>
                <td data-etiqueta="Estado"><app-estado-chip [estado]="a.estado" [mapa]="estilos" /></td>
                <td class="celda-acciones">
                  <app-acciones-fila [acciones]="accionesDe(a)" [nombre]="a.numero ?? 'borrador ' + a.id" (elegir)="accion($event, a)" />
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      <app-paginador [total]="total()" [(pagina)]="pagina" [(porPagina)]="porPagina" nombre="acta(s)" />
    } @else if (!cargando() && !error()) {
      @if (cuentaFiltros()) {
        <app-estado-vacio class="tarjeta" variante="sin-resultados" titulo="Nada coincide con los filtros"
                          accion="Limpiar filtros" (accionar)="limpiar()" />
      } @else {
        <app-estado-vacio class="tarjeta" icono="acta" titulo="Aún no hay actas"
                          [descripcion]="puedeEditar() ? 'Registra la entrega de equipos o insumos a un área, o la devolución de equipos: al emitirla se numera y el inventario se actualiza.' : 'Cuando se registren, aparecerán aquí.'"
                          [accion]="puedeEditar() ? 'Nueva acta' : ''" (accionar)="nueva()" />
      }
    }

    <app-modal [abierto]="!!borrador()" [titulo]="'Nueva ' + textos(borrador()).titulo.toLowerCase()" ancho="lg" (cerrar)="borrador.set(null)">
      @if (borrador(); as b) {
        @if (datosForm(); as d) {
          <app-acta-form [borrador]="b" [tipoEditable]="true" [areas]="d.areas" [opcionesActivos]="d.activos" [opcionesInsumos]="d.insumos" (guardar)="guardar()" />
        } @else {
          <p class="p-6 text-center text-sm text-texto-3">Cargando…</p>
        }
      }
      <ng-container pie>
        <button class="btn-secundario" (click)="borrador.set(null)">Cancelar</button>
        <button class="btn-primario" type="submit" form="form-acta" [disabled]="guardando() || !datosForm()" [appBotonGuardar]="guardando()">Guardar borrador</button>
      </ng-container>
    </app-modal>
  `,
})
export class ActasComponent implements OnInit {
  private readonly servicio = inject(ActasService);
  private readonly insumos = inject(InsumosService);
  private readonly jerarquia = inject(JerarquiaService);
  private readonly permisos = inject(PermisosService);
  private readonly notificaciones = inject(NotificacionesService);
  private readonly confirmacion = inject(ConfirmacionService);
  private readonly router = inject(Router);

  protected readonly estilos = ESTILOS_ESTADO_ACTA;
  protected readonly estilosTipo = ESTILOS_TIPO_ACTA;
  protected readonly puedeEditar = computed(() => this.permisos.puedeEditar('actas'));

  protected readonly busqueda = signal('');
  private readonly busquedaDiferida = senalDiferida(this.busqueda);
  protected readonly estado = signal<EstadoActa | null>(null);
  protected readonly tipo = signal<TipoActa | null>(null);
  protected readonly areaId = signal<number | null>(null);
  protected readonly desde = signal<string | null>(null);
  protected readonly hasta = signal<string | null>(null);
  protected readonly pagina = signal(1);
  protected readonly porPagina = signal(20);

  protected readonly items = signal<Acta[]>([]);
  protected readonly total = signal(0);
  protected readonly cargando = signal(false);
  protected readonly error = signal('');
  private readonly areas = signal<OpcionBuscador[]>([]);

  protected readonly borrador = signal<BorradorActa | null>(null);
  protected readonly datosForm = signal<DatosFormActa | null>(null);
  protected readonly guardando = signal(false);

  protected readonly filtrosBarra = computed<FiltroBarra[]>(() => [
    { clave: 'tipo', etiqueta: 'Tipo', valor: this.tipo(), opciones: TIPOS_ACTA.map((t) => ({ valor: t.valor, texto: t.texto })) },
    { clave: 'estado', etiqueta: 'Estado', valor: this.estado(), opciones: ESTADOS_ACTA.map((e) => ({ valor: e.valor, texto: e.texto })) },
    { clave: 'area', etiqueta: 'Área', valor: this.areaId(), opciones: this.areas().map((a) => ({ valor: a.id, texto: a.texto })) },
  ]);
  protected readonly chipsFechas = computed<ChipFiltro[]>(() =>
    chipsRango({ desde: this.desde(), hasta: this.hasta() }, fechaActual(environment.zonaHoraria)));

  protected readonly cuentaFiltros = computed(
    () => (this.busqueda().trim() ? 1 : 0) + (this.estado() ? 1 : 0) + (this.tipo() ? 1 : 0) + (this.areaId() !== null ? 1 : 0) + (this.desde() || this.hasta() ? 1 : 0),
  );

  protected readonly descripcion = computed(() => {
    const n = this.total();
    return `Entregas a las áreas y devoluciones de equipos · ${n} ${n === 1 ? 'acta' : 'actas'}${this.cuentaFiltros() ? ' con estos filtros' : ''}`;
  });

  constructor() {
    effect(() => {
      this.busquedaDiferida();
      this.estado();
      this.tipo();
      this.areaId();
      this.desde();
      this.hasta();
      untracked(() => this.pagina.set(1));
    });
    effect(() => {
      this.busquedaDiferida();
      this.estado();
      this.tipo();
      this.areaId();
      this.desde();
      this.hasta();
      this.pagina();
      this.porPagina();
      untracked(() => void this.cargar());
    });
  }

  ngOnInit(): void {
    this.jerarquia.arbol().then((arbol) => this.areas.set(opcionesArea(arbol, true)), () => this.areas.set([]));
  }

  protected async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      const pagina = await this.servicio.listar(parametrosActas({
        texto: this.busquedaDiferida(), estado: this.estado(), tipo: this.tipo(), areaId: this.areaId(), desde: this.desde(), hasta: this.hasta(),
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
    if (clave === 'estado') this.estado.set(valor as EstadoActa | null);
    else if (clave === 'tipo') this.tipo.set(valor as TipoActa | null);
    else if (clave === 'area') this.areaId.set(valor as number | null);
  }

  protected quitarFecha(clave: string): void {
    if (clave === 'fecha') {
      this.desde.set(null);
      this.hasta.set(null);
    }
  }

  protected limpiar(): void {
    this.busqueda.set('');
    this.estado.set(null);
    this.tipo.set(null);
    this.areaId.set(null);
    this.desde.set(null);
    this.hasta.set(null);
  }

  protected textos(a: { tipo: TipoActa } | null): ReturnType<typeof textosActa> {
    return textosActa(a?.tipo);
  }

  protected accionesDe(a: Acta): AccionFila[] {
    return [
      { clave: 'ver', texto: 'Ver detalle', icono: 'ver' },
      { clave: 'pdf', texto: 'Descargar PDF', icono: 'descargar' },
      { clave: 'eliminar', texto: 'Eliminar borrador', icono: 'eliminar', peligro: true, oculta: a.estado !== 'borrador' || !this.puedeEditar() },
    ];
  }

  protected accion(clave: string, a: Acta): void {
    if (clave === 'ver') void this.router.navigate(['/actas', a.id]);
    else if (clave === 'pdf') void this.descargar(a);
    else if (clave === 'eliminar') void this.eliminar(a);
  }

  private async descargar(a: Acta): Promise<void> {
    try {
      descargarBlob(nombrePdf(a), await this.servicio.pdf(a.id));
    } catch (e) {
      this.notificaciones.error(e, 'No se descargó el PDF');
    }
  }

  protected async nueva(): Promise<void> {
    this.borrador.set({ ...borradorVacioActa(this.tipo() ?? 'entrega'), area_id: this.areaId() });
    this.datosForm.set(null);
    try {
      this.datosForm.set(await cargarDatosFormActa(this.jerarquia, this.servicio, this.insumos));
    } catch (e) {
      this.notificaciones.error(e, 'No se cargaron las áreas, activos o insumos');
    }
  }

  protected async guardar(): Promise<void> {
    const b = this.borrador();
    if (!b) return;
    const problema = validarBorradorActa(b);
    if (problema) return this.notificaciones.aviso(problema);
    this.guardando.set(true);
    try {
      const acta = await this.servicio.crear(payloadNuevaActa(b));
      this.notificaciones.exito('Borrador guardado: revísalo y emítelo cuando esté listo.');
      this.borrador.set(null);
      await this.router.navigate(['/actas', acta.id]);
    } catch (e) {
      this.notificaciones.error(e, 'No se guardó el acta');
    } finally {
      this.guardando.set(false);
    }
  }

  protected async eliminar(a: Acta): Promise<void> {
    const ok = await this.confirmacion.pedir({
      titulo: 'Eliminar borrador',
      mensaje: `El borrador #${a.id} para ${a.receptor_nombre} se elimina con sus líneas.`,
    });
    if (!ok) return;
    try {
      await this.servicio.eliminar(a.id);
      this.notificaciones.exito('Borrador eliminado.');
      await this.cargar();
    } catch (e) {
      this.notificaciones.error(e, 'No se eliminó el borrador');
    }
  }
}
