import { Component, computed, effect, inject, OnInit, signal, untracked } from '@angular/core';
import { ResaltadoService } from '../../core/resaltado.service';
import { confirmarGuardado } from '../../compartido/guardado';
import { EstadoVacioComponent } from '../../compartido/estado-vacio.component';
import { PageHeaderComponent } from '../../compartido/page-header.component';
import { FormsModule } from '@angular/forms';
import { senalDiferida } from '../../compartido/filtros.component';
import { FiltroBarra, ValorFiltro } from '../../compartido/barra-filtros';
import { PaginadorComponent } from '../../compartido/paginador.component';
import { BarraFiltrosComponent } from '../../compartido/barra-filtros.component';
import { MESES } from '../../core/fechas';
import { Router, RouterLink } from '@angular/router';
import { ModalComponent } from '../../compartido/modal.component';
import { AuthService } from '../../core/auth.service';
import { InventarioService, OpcionActivo } from '../../core/inventario.service';
import { PermisosService } from '../../core/permisos.service';
import { NotificacionesService } from '../../core/notificaciones.service';
import {
  ArbolJerarquia, AtencionSoporte, CambiosAtencionSoporte, CATEGORIAS_SOPORTE, SoporteService, UsuarioSoporte,
} from '../../core/soporte.service';
import { IconoComponent } from '../../compartido/icono.component';
import { ImportarAtencionesCsvComponent } from './importar-atenciones-csv.component';
import { AtencionesSoporteTablaComponent } from './atenciones-soporte-tabla.component';
import { TicketSoporteFormComponent } from './ticket-soporte-form.component';
import { TicketSoporteComponent } from './ticket-soporte.component';
import { ConfirmacionService } from '../../core/confirmacion.service';
import { editableEnSoporte } from './pendientes-soporte';
import { areasReclasificables, reclasificada } from './reclasificar-soporte';
import { DestinoSoporte, SelectorAreaSoporteComponent } from './selector-area-soporte.component';

/** Filter values (the technician filter is only for Jefe / dashboard users) */
interface FiltroSoporte {
  q: string;
  categoria: string;
  /** YYYY-MM */
  mes: string;
  tecnico: number | null;
}

const SIN_FILTRO: FiltroSoporte = { q: '', categoria: '', mes: '', tecnico: null };

/** "2026-10" → "Octubre 2026" */
function nombreMes(mes: string): string {
  const [anio, m] = mes.split('-');
  return `${MESES[Number(m) - 1]} ${anio}`;
}

/** Option of the technician filter */
interface OpcionTecnico {
  id: number;
  nombre: string;
}

/**
 * Atenciones de Soporte (la tabla de Soporte, distinta de las atenciones de
 * laboratorio de /atenciones). Búsqueda, categoría, mes y técnico los filtra
 * y pagina el backend (`GET /api/atenciones/pagina`, con el total). El ticket
 * se abre en una ventana y solo su dueño puede editarlo o eliminarlo.
 */
@Component({
  selector: 'app-atenciones-soporte',
  imports: [EstadoVacioComponent, BarraFiltrosComponent, PageHeaderComponent, FormsModule, ModalComponent, AtencionesSoporteTablaComponent, TicketSoporteComponent, TicketSoporteFormComponent, SelectorAreaSoporteComponent, PaginadorComponent, IconoComponent, ImportarAtencionesCsvComponent, RouterLink],
  template: `
    <app-page-header titulo="Atenciones de soporte" [descripcion]="total() + ' registros'">
      @if (puedeRegistrar()) {
        <ng-container acciones>
          <button type="button" class="btn-secundario min-h-11" (click)="importandoCsv.set(true)">
            <app-icono nombre="subir" [tamano]="16" /> Importar CSV
          </button>
          <!-- Técnicos have it in the top bar on desktop, so here only on phones; everyone else (the Jefe) keeps it here -->
          <a class="btn-primario min-h-11" [class.lg:hidden]="auth.esTecnico()" routerLink="/soporte/atenciones/nueva">
            <app-icono nombre="agregar" [tamano]="16" /> Registrar atención
          </a>
        </ng-container>
      }
    </app-page-header>

<app-barra-filtros etiqueta="Filtros de atenciones" placeholder="Buscar por área o qué pasó"
                       [busqueda]="q()" (busquedaChange)="q.set($event)"
                       [filtros]="filtrosBarra()" (elegir)="elegirFiltro($event.clave, $event.valor)" (limpiar)="limpiar()" />

    @if (cargando() && !cargado()) {
      <p class="text-sm text-slate-500">Cargando…</p>
    } @else if (error()) {
      <div class="tarjeta border-red-300 bg-red-50 p-4 text-sm text-red-800">
        No se pudieron cargar las atenciones: {{ error() }}
        <button class="btn-secundario btn-sm ml-2" (click)="cargar()">Reintentar</button>
      </div>
    } @else if (!total() && !hayFiltros()) {
      <app-estado-vacio class="tarjeta" titulo="No hay atenciones registradas"
                        descripcion="Cuando registres la primera atención de soporte, aparecerá en esta lista."
                        [accion]="puedeRegistrar() ? 'Registrar atención' : ''" (accionar)="nueva()" />
    } @else if (!total()) {
      <app-estado-vacio class="tarjeta" variante="sin-resultados" titulo="Ninguna atención coincide con los filtros"
                        descripcion="Prueba con otro mes o categoría, o limpia los filtros para ver todas las atenciones."
                        accion="Limpiar filtros" (accionar)="limpiar()" />
    } @else {
      <app-atenciones-soporte-tabla [atenciones]="atenciones()" (ver)="abrir($event)" />
      <app-paginador [total]="total()" [(pagina)]="pagina" [(porPagina)]="porPagina" nombre="registro(s)" />
    }

    <!-- The ticket and its edit mode share the paper: no card around either -->
    <app-modal [abierto]="!!abierta()" [titulo]="(editando() ? 'Editar ticket #' : 'Ticket #') + (abierta()?.numero_tecnico ?? abierta()?.id ?? '')"
               ancho="ticket" variante="libre" [cerrarConFondo]="!editando()" (cerrar)="cerrar()">
      @if (abierta(); as a) {
        @if (editando() && a.estado !== 'pendiente') {
          @if (arbol()) {
            <app-ticket-soporte-form [atencion]="a" [arbol]="arbol()" [usuarios]="colaboradores()" [guardando]="guardando()" [guardado]="guardado()"
                                     (guardar)="guardar(a, $event)" (cancelar)="editando.set(false)" />
          } @else {
            <p class="tarjeta m-0 p-4 text-sm text-texto-2">Cargando áreas…</p>
          }
        } @else {
          <app-ticket-soporte [atencion]="a" [activos]="mapaActivos()" [puedeEditar]="puedeRegistrar() && esDueno(a)" [eliminando]="eliminando()"
                              [puedeResolver]="puedeResolver(a)" [resolviendo]="guardando()" [puedeRegistrar]="puedeRegistrar()" [puedeReclasificar]="puedeReclasificar()"
                              (editar)="editar()" (eliminar)="eliminar(a)" (resolver)="resolver(a, $event)" (parecida)="parecida(a)" (reclasificar)="reclasificarDesdeTicket(a)" />
        }
      }
    </app-modal>

    <app-modal [abierto]="importandoCsv()" titulo="Importar atenciones desde CSV" ancho="lg" (cerrar)="importandoCsv.set(false)">
      @if (importandoCsv()) { <app-importar-atenciones-csv (importado)="alImportarCsv()" /> }
    </app-modal>

    <app-modal [abierto]="!!reclasificando()" [titulo]="'Reclasificar área · Atención #' + (reclasificando()?.id ?? '')" (cerrar)="cerrarReclasificar()">
      @if (reclasificando(); as a) {
        <p class="mb-3 text-sm text-texto-2">Área actual: <span class="font-medium">{{ a.area_solicitante }}</span>. Solo cambia la clasificación; el contenido de la atención no se toca.</p>
        @if (arbol()) {
          <app-selector-area-soporte idCampo="reclasificar-area" etiqueta="Nueva área" [destinos]="areasDestino()" [(seleccion)]="destino" />
          <div class="mt-4 flex justify-end gap-2">
            <button class="btn-secundario" type="button" (click)="cerrarReclasificar()">Cancelar</button>
            <button class="btn-primario" type="button" [disabled]="!destino() || destino()!.area_id === a.area_id || guardando()"
                    (click)="confirmarReclasificar(a)">{{ guardando() ? 'Guardando…' : 'Reclasificar' }}</button>
          </div>
        } @else {
          <p class="text-sm text-slate-500">Cargando áreas…</p>
        }
      }
    </app-modal>
  `,
})
export class AtencionesSoporteComponent implements OnInit {
  private readonly confirmacion = inject(ConfirmacionService);
  protected readonly auth = inject(AuthService);
  private readonly permisos = inject(PermisosService);
  /** Create, edit and delete own atenciones: soporte_atenciones editar */
  protected readonly puedeRegistrar = computed(() => this.permisos.puedeEditar('soporte_atenciones'));
  /** inventario ver reads the asset list that names linked assets (shown as text: Inventario is being retired) */
  protected readonly verInventario = computed(() => this.permisos.puedeVer('inventario'));
  /** Change only the área of any attention (PATCH .../jerarquia): soporte_gestion editar */
  protected readonly puedeReclasificar = computed(() => this.permisos.puedeEditar('soporte_gestion'));
  private readonly inventario = inject(InventarioService);
  /** Office assets (picker list): names the linked asset and feeds the edit picker; null when not readable */
  protected readonly activos = signal<OpcionActivo[] | null>(null);
  private cargandoActivos = false;
  protected readonly mapaActivos = computed(() => new Map((this.activos() ?? []).map((o) => [o.id, o])));
  private readonly soporte = inject(SoporteService);
  private readonly notificaciones = inject(NotificacionesService);
  private readonly router = inject(Router);

  protected readonly categorias = CATEGORIAS_SOPORTE;

  /** Filters apply on change (the API filters); the text search waits for a pause in typing */
  protected readonly q = signal(SIN_FILTRO.q);
  private readonly qDiferida = senalDiferida(this.q);
  protected readonly categoria = signal(SIN_FILTRO.categoria);
  /** YYYY-MM */
  protected readonly mes = signal(SIN_FILTRO.mes);
  /** Only for Jefe / dashboard users */
  protected readonly tecnico = signal<number | null>(SIN_FILTRO.tecnico);
  /** Months that have atenciones (newest first, from the API): the month filter only offers those */
  private readonly meses = signal<string[]>([]);
  protected readonly filtrosBarra = computed<FiltroBarra[]>(() => {
    const filtros: FiltroBarra[] = [
      { clave: 'categoria', etiqueta: 'Categoría', valor: this.categoria(), todos: '', textoTodos: 'Todas',
        opciones: this.categorias.map((c) => ({ valor: c, texto: c })) },
      { clave: 'mes', etiqueta: 'Mes', valor: this.mes(), todos: '',
        opciones: [...new Set([this.mes(), ...this.meses()].filter(Boolean))].map((m) => ({ valor: m, texto: nombreMes(m) })) },
    ];
    if (this.auth.puedeVerDashboard()) {
      filtros.push({ clave: 'tecnico', etiqueta: 'Técnico', valor: this.tecnico(),
        opciones: this.tecnicos().map((t) => ({ valor: t.id, texto: t.nombre })) });
    }
    return filtros;
  });
  /** Server-side paging: the current page, its size and the total matching rows */
  protected readonly pagina = signal(1);
  protected readonly porPagina = signal(50);
  protected readonly total = signal(0);
  /** First page arrived: later reloads keep the table on screen */
  protected readonly cargado = signal(false);
  protected readonly hayFiltros = computed(() =>
    !!(this.qDiferida().trim() || this.categoria() || this.mes() || this.tecnico()));
  /** Only the newest request may write the list (filters can change while one is in flight) */
  private peticion = 0;

  /** Rows of the current page */
  protected readonly atenciones = signal<AtencionSoporte[]>([]);
  protected readonly tecnicos = signal<OpcionTecnico[]>([]);
  protected readonly colaboradores = signal<UsuarioSoporte[]>([]);
  protected readonly arbol = signal<ArbolJerarquia | null>(null);
  protected readonly cargando = signal(true);
  protected readonly error = signal('');

  protected readonly abierta = signal<AtencionSoporte | null>(null);
  protected readonly editando = signal(false);
  private readonly resaltado = inject(ResaltadoService);
  protected readonly guardando = signal(false);
  /** The primary button shows "✓ Guardado" for a moment after a save (confirmarGuardado) */
  protected readonly guardado = signal(false);
  protected readonly eliminando = signal(false);
  /** Attention whose área is being reclassified, and the área picked for it */
  protected readonly reclasificando = signal<AtencionSoporte | null>(null);
  protected readonly destino = signal<DestinoSoporte | null>(null);
  protected readonly areasDestino = computed(() => areasReclasificables(this.arbol()));
  /** CSV import modal (soporte_atenciones editar); it stays open to show the row report */
  protected readonly importandoCsv = signal(false);

  constructor() {
    // A filter change goes back to page 1
    effect(() => {
      this.qDiferida();
      this.categoria();
      this.mes();
      this.tecnico();
      untracked(() => this.pagina.set(1));
    });
    // Any filter, page or page-size change asks the API again
    effect(() => {
      this.qDiferida();
      this.categoria();
      this.mes();
      this.tecnico();
      this.pagina();
      this.porPagina();
      untracked(() => void this.cargar());
    });
  }

  ngOnInit(): void {
    if (this.auth.puedeVerDashboard()) void this.cargarTecnicos();
  }

  protected async cargar(): Promise<void> {
    const numero = ++this.peticion;
    this.cargando.set(true);
    this.error.set('');
    try {
      const pagina = await this.soporte.paginaAtenciones(
        { q: this.qDiferida(), categoria: this.categoria(), mes: this.mes(), usuarioId: this.tecnico() },
        this.pagina(), this.porPagina(),
      );
      if (numero !== this.peticion) return;
      this.atenciones.set(pagina.items);
      this.total.set(pagina.total);
      this.meses.set(pagina.meses);
      this.cargado.set(true);
      void this.cargarActivos();
    } catch (e) {
      if (numero === this.peticion) this.error.set(e instanceof Error ? e.message : String(e));
    } finally {
      if (numero === this.peticion) this.cargando.set(false);
    }
  }

  /** Loaded once; a refusal (403) leaves the asset as "Activo #id" and hides the edit picker */
  private async cargarActivos(): Promise<void> {
    if (this.activos() !== null || this.cargandoActivos) return;
    if (!this.permisos.puedeVer('soporte_atenciones') && !this.verInventario()) return;
    this.cargandoActivos = true;
    try {
      this.activos.set(await this.inventario.opciones('', 500));
    } catch {
      this.activos.set(null);
    } finally {
      this.cargandoActivos = false;
    }
  }

  /** Técnicos and Jefes, including the ones on leave (Django `_tecnicos_para_filtrar`) */
  private async cargarTecnicos(): Promise<void> {
    try {
      const usuarios = await this.soporte.usuarios(true);
      this.tecnicos.set(
        usuarios
          .filter((u) => u.role === 'Tecnico' || u.role === 'Jefe')
          .map((u) => ({ id: u.id, nombre: u.display_name + (u.activo ? '' : ' (de baja)') }))
          .sort((a, b) => a.nombre.localeCompare(b.nombre)),
      );
    } catch (e) {
      this.notificaciones.error(e, 'No se cargó la lista de técnicos');
    }
  }

  /** The effects reload from page 1 */
  protected elegirFiltro(clave: string, valor: ValorFiltro): void {
    if (clave === 'tecnico') this.tecnico.set((valor as number | null) ?? null);
    if (clave === 'categoria') this.categoria.set((valor as string) ?? '');
    if (clave === 'mes') this.mes.set((valor as string) ?? '');
  }

  protected limpiar(): void {
    this.q.set(SIN_FILTRO.q);
    this.categoria.set(SIN_FILTRO.categoria);
    this.mes.set(SIN_FILTRO.mes);
    this.tecnico.set(SIN_FILTRO.tecnico);
  }

  /** New rows land on page 1 (newest first): go there, or reload if already on it */
  protected alImportarCsv(): void {
    if (this.pagina() === 1) void this.cargar();
    else this.pagina.set(1);
  }

  /** Nueva atención with this ticket's área and category already chosen */
  protected parecida(a: AtencionSoporte): void {
    const queryParams = { ...(a.area_id ? { area_id: a.area_id } : {}), categoria: a.categoria };
    void this.router.navigate(['/soporte/atenciones/nueva'], { queryParams });
  }

  protected nueva(): void {
    void this.router.navigate(['/soporte/atenciones/nueva']);
  }

  protected esDueno(a: AtencionSoporte): boolean {
    return a.usuario_id === this.auth.perfil()?.usuario_id;
  }

  protected abrir(a: AtencionSoporte): void {
    this.editando.set(false);
    this.abierta.set(a);
  }

  protected cerrar(): void {
    this.abierta.set(null);
    this.editando.set(false);
  }

  /** Same rule as the API's resolver: the author, the assignee or soporte_gestion editar */
  protected puedeResolver(a: AtencionSoporte): boolean {
    const yo = this.auth.perfil()?.usuario_id ?? null;
    return a.estado === 'pendiente' && this.puedeRegistrar()
      && (this.puedeReclasificar() || (yo !== null && (a.usuario_id === yo || a.asignado_a_id === yo)));
  }

  /** Closes a pending ticket from its own detail (the Pendientes inbox is being retired) */
  protected async resolver(a: AtencionSoporte, solucion: string): Promise<void> {
    this.guardando.set(true);
    try {
      await this.soporte.resolver(a.id, solucion);
      this.notificaciones.exito(`Atención #${a.id} resuelta`);
      this.cerrar();
      await this.cargar();
      this.resaltado.marcar('atenciones-soporte', a.id);
    } catch (e) {
      this.notificaciones.error(e, 'No se pudo resolver');
    } finally {
      this.guardando.set(false);
    }
  }

  /** The edit form needs the area tree and the collaborators: loaded once, on demand */
  protected async editar(): Promise<void> {
    // Defense in depth: pending tickets never open the general edit form
    const a = this.abierta();
    if (!a || !editableEnSoporte(a, this.puedeRegistrar() && this.esDueno(a))) return;
    this.editando.set(true);
    if (this.arbol()) return;
    try {
      const [arbol, usuarios] = await Promise.all([this.soporte.arbol(), this.soporte.usuarios()]);
      this.colaboradores.set(usuarios);
      this.arbol.set(arbol);
    } catch (e) {
      this.notificaciones.error(e, 'No se pudo abrir la edición');
      this.editando.set(false);
    }
  }

  protected async guardar(a: AtencionSoporte, cambios: CambiosAtencionSoporte): Promise<void> {
    this.guardando.set(true);
    try {
      await this.soporte.actualizarAtencion(a.id, cambios);
      this.notificaciones.exito(`Atención #${a.id} actualizada`);
      await confirmarGuardado(this.guardado);
      this.cerrar();
      await this.cargar();
      this.resaltado.marcar('atenciones-soporte', a.id);
    } catch (e) {
      this.notificaciones.error(e, 'No se pudo guardar');
    } finally {
      this.guardando.set(false);
    }
  }

  /** From the ticket: its modal closes and the área picker opens on its own */
  protected reclasificarDesdeTicket(a: AtencionSoporte): void {
    this.cerrar();
    void this.abrirReclasificar(a);
  }

  /** The área picker reuses the tree of the edit form (loaded once, on demand) */
  protected async abrirReclasificar(a: AtencionSoporte): Promise<void> {
    if (!this.puedeReclasificar()) return;
    this.destino.set(null);
    this.reclasificando.set(a);
    if (this.arbol()) return;
    try {
      this.arbol.set(await this.soporte.arbol());
    } catch (e) {
      this.notificaciones.error(e, 'No se cargaron las áreas');
      this.reclasificando.set(null);
    }
  }

  protected cerrarReclasificar(): void {
    this.reclasificando.set(null);
    this.destino.set(null);
  }

  /** The row changes in place: the API answers 204 and derives the rest from the área */
  protected async confirmarReclasificar(a: AtencionSoporte): Promise<void> {
    const areaId = this.destino()?.area_id;
    const arbol = this.arbol();
    if (!areaId || !arbol) return;
    this.guardando.set(true);
    try {
      await this.soporte.reclasificar(a.id, areaId);
      const nueva = reclasificada(a, arbol, areaId);
      this.atenciones.update((lista) => lista.map((x) => (x.id === a.id ? nueva : x)));
      this.notificaciones.exito(`Atención #${a.id} reclasificada`);
      this.cerrarReclasificar();
      this.resaltado.marcar('atenciones-soporte', a.id);
    } catch (e) {
      this.notificaciones.error(e, 'No se pudo reclasificar');
    } finally {
      this.guardando.set(false);
    }
  }

  protected async eliminar(a: AtencionSoporte): Promise<void> {
    if (!(await this.confirmacion.pedir({ titulo: '¿Eliminar esta atención?', mensaje: `Se borra la atención #${a.id}.`, aceptar: 'Sí, eliminar la atención' }))) return;
    this.eliminando.set(true);
    try {
      await this.soporte.eliminarAtencion(a.id);
      this.notificaciones.exito(`Atención #${a.id} eliminada`);
      this.cerrar();
      // The page refills from the next one and the total drops
      await this.cargar();
    } catch (e) {
      this.notificaciones.error(e, 'No se pudo eliminar');
    } finally {
      this.eliminando.set(false);
    }
  }
}
