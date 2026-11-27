import { Component, computed, DestroyRef, inject, input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AccionFila } from '../../compartido/acciones-fila';
import { AccionesFilaComponent } from '../../compartido/acciones-fila.component';
import { BarraFiltrosComponent } from '../../compartido/barra-filtros.component';
import { InterruptorBarra } from '../../compartido/barra-filtros';
import { BotonGuardarDirective } from '../../compartido/boton-guardar.directive';
import { normalizar } from '../../compartido/buscador.component';
import { EstadoChipComponent } from '../../compartido/estado-chip.component';
import { EstadoVacioComponent } from '../../compartido/estado-vacio.component';
import { FechaPipe } from '../../compartido/fecha.pipe';
import { confirmarGuardado } from '../../compartido/guardado';
import { PageHeaderComponent } from '../../compartido/page-header.component';
import { ResaltarDirective } from '../../compartido/resaltar.directive';
import { AuthService } from '../../core/auth.service';
import { InsumosService, OpcionInsumo } from '../../core/insumos.service';
import { NotificacionesService } from '../../core/notificaciones.service';
import { PendientesSoporteService } from '../../core/pendientes-soporte.service';
import { PermisosService } from '../../core/permisos.service';
import { ResaltadoService } from '../../core/resaltado.service';
import { AtencionSoporte, SoporteService, UsuarioSoporte } from '../../core/soporte.service';
import { LineaInsumo, lineasInsumoResolver, validarLineasInsumo } from '../inventario/insumos';
import { GuiasSugeridasComponent } from '../operacion/guias-sugeridas.component';
import { InsumosUsadosComponent } from './insumos-usados.component';
import {
  accionesPendiente, idResaltado, MAPA_ORIGEN, MAPA_PRIORIDAD, MOTIVO_DEVOLUCION_MAX, motivoDevolucionValido,
  textoMotivo,
} from './pendientes-soporte';
import { edadActual, MAPA_SEMAFORO, ordenarPorSemaforo, semaforo, Semaforo, soloVencidas, textoEdad } from './semaforo-pendientes';

/** Ages recompute locally once a minute: no request, the list reloads only on load and actions */
const TICK_EDAD_MS = 60_000;

const LISTA = 'pendientes-soporte';

type TipoEdicion = 'resolver' | 'reasignar' | 'devolver';

/** The row being worked on: closing it, picking another technician or sending it back to its lab */
interface Edicion {
  id: number;
  tipo: TipoEdicion;
}

/**
 * Pendientes de Soporte (container): open tickets, mine by default, most urgent first
 * (`GET /api/atenciones/pendientes`). "Todas" needs soporte_gestion ver. Each row can be
 * closed with a solution (assignee, creator or soporte_gestion editar) and, with
 * soporte_gestion editar, reassigned. A ticket escalated from a lab can also be sent back
 * to it with a reason (same people who can close it). Keeps the sidebar badge in sync.
 */
@Component({
  selector: 'app-pendientes-soporte',
  imports: [
    GuiasSugeridasComponent,
    AccionesFilaComponent, BarraFiltrosComponent, BotonGuardarDirective, EstadoChipComponent, EstadoVacioComponent,
    FechaPipe, FormsModule, InsumosUsadosComponent, PageHeaderComponent, ResaltarDirective,
  ],
  template: `
    <app-page-header titulo="Pendientes de Soporte" descripcion="Atenciones de Soporte que esperan solución"
                     [accion]="puedeRegistrar() ? 'Nueva atención' : ''" accionRuta="/soporte/atenciones/nueva" />

    <app-barra-filtros class="mb-4 block" [(busqueda)]="busqueda" placeholder="Buscar por descripción, área o técnico"
                       etiquetaBusqueda="Buscar pendientes" [interruptores]="interruptores()"
                       (alternar)="alternar($event)" (limpiar)="limpiar()" />

    @if (error()) {
      <div class="tarjeta border-critico-punto/40 bg-critico-fondo p-4 text-sm text-critico-texto" role="alert">
        No se pudieron cargar las atenciones pendientes. Revisa la conexión y reintenta.
        <button class="btn-secundario btn-sm ml-2" type="button" (click)="cargar()">Reintentar</button>
      </div>
    } @else if (visibles().length) {
      <ul class="superficie-lista divide-y divide-borde" aria-label="Atenciones pendientes" [attr.aria-busy]="cargando()">
        @for (a of visibles(); track a.id) {
          <li class="fila py-3 first:pt-4" [appResaltar]="lista" [resaltarId]="a.id">
            <div class="flex items-start gap-3">
              <div class="min-w-0 flex-1">
                <p class="flex flex-wrap items-center gap-1.5 text-xs">
                  <app-estado-chip [estado]="'' + (a.prioridad ?? 2)" [mapa]="mapaPrioridad" />
                  @if (a.atencion_lab_id) { <app-estado-chip estado="lab" [mapa]="mapaOrigen" titulo="Escalada desde un ticket de laboratorio" /> }
                  <span class="font-semibold text-texto">{{ lugar(a) }}</span>
                  <span class="text-texto-3">· {{ a.usuario_solicitante }}</span>
                  <app-estado-chip [estado]="color(a)" [mapa]="mapaSemaforo" [etiqueta]="textoEdad(minutos(a))"
                                   [titulo]="mapaSemaforo[color(a)].etiqueta + ' · registrada el ' + (a.fecha_registro | fecha)" />
                </p>
                <p class="mt-1.5 text-sm break-words whitespace-pre-line text-texto">{{ a.descripcion }}</p>
                <p class="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-texto-2">
                  @if (motivo(a); as m) { <span>Motivo: <b class="font-medium">{{ m }}</b></span> }
                  <span>{{ a.asignado_a_nombre ? 'Asignada a ' + a.asignado_a_nombre : 'Sin asignar' }}</span>
                  <span class="text-texto-3">{{ a.categoria }}</span>
                </p>
              </div>
              <app-acciones-fila class="shrink-0" [acciones]="acciones(a)" [nombre]="a.descripcion" (elegir)="abrir(a, $event)" />
            </div>

            @if (edicion(); as e) {
              @if (e.id === a.id && e.tipo === 'resolver') {
                <form class="entra-flotante mt-3 space-y-2" (ngSubmit)="resolver(a)">
                  <label class="etiqueta" [for]="'sol-' + a.id">Solución</label>
                  <textarea class="campo" rows="3" name="solucion" [id]="'sol-' + a.id" required
                            [ngModel]="solucion()" (ngModelChange)="solucion.set($event)"></textarea>
                  @if (puedeInsumos()) {
                    <app-insumos-usados [opciones]="opcionesInsumo()" [(lineas)]="lineasInsumo" />
                  }
                  <app-guias-sugeridas titulo="Guías para esta categoría" [categoriaSoporte]="a.categoria" [seleccionable]="true"
                                       textoElegir="Usé esta guía" [seleccionada]="guiaResolver()" (seleccionar)="guiaResolver.set($event)" />
                  <div class="flex flex-wrap gap-2">
                    <button class="btn-primario btn-sm" type="submit" [disabled]="guardando() || !solucion().trim()"
                            [appBotonGuardar]="guardando()" [guardado]="guardado()" textoGuardado="Resuelta">Cerrar atención</button>
                    <button class="btn-secundario btn-sm" type="button" [disabled]="guardando()" (click)="cerrarEdicion()">Cancelar</button>
                  </div>
                </form>
              } @else if (e.id === a.id && e.tipo === 'devolver') {
                <form class="entra-flotante mt-3 space-y-2" (ngSubmit)="devolver(a)">
                  <label class="etiqueta" [for]="'dev-' + a.id">¿Por qué la devuelves al laboratorio?</label>
                  <textarea class="campo" rows="2" name="motivo" [id]="'dev-' + a.id" required [attr.maxlength]="motivoMax"
                            placeholder="Ej.: es un tema del laboratorio, falta el repuesto…"
                            [ngModel]="motivoDevolucion()" (ngModelChange)="motivoDevolucion.set($event)"></textarea>
                  <div class="flex flex-wrap gap-2">
                    <button class="btn-primario btn-sm" type="submit" [disabled]="guardando() || !motivoValido()"
                            [appBotonGuardar]="guardando()" [guardado]="guardado()" textoGuardado="Devuelta">Devolver al lab</button>
                    <button class="btn-secundario btn-sm" type="button" [disabled]="guardando()" (click)="cerrarEdicion()">Cancelar</button>
                  </div>
                </form>
              } @else if (e.id === a.id) {
                <form class="entra-flotante mt-3 flex flex-wrap items-end gap-2" (ngSubmit)="reasignar(a)">
                  <div class="min-w-48 flex-1">
                    <label class="etiqueta" [for]="'asig-' + a.id">Técnico</label>
                    <select class="campo" name="tecnico" [id]="'asig-' + a.id" [ngModel]="tecnico()" (ngModelChange)="tecnico.set($event)">
                      <option [ngValue]="null">— Sin asignar —</option>
                      @for (u of tecnicos(); track u.id) { <option [ngValue]="u.id">{{ u.display_name }}</option> }
                    </select>
                  </div>
                  <button class="btn-primario btn-sm" type="submit" [disabled]="guardando() || tecnico() === a.asignado_a_id"
                          [appBotonGuardar]="guardando()" [guardado]="guardado()">Reasignar</button>
                  <button class="btn-secundario btn-sm" type="button" [disabled]="guardando()" (click)="cerrarEdicion()">Cancelar</button>
                </form>
              }
            }
          </li>
        }
      </ul>
    } @else if (cargando()) {
      <p class="superficie-lista py-10 text-center text-sm text-texto-2">Cargando…</p>
    } @else if (busqueda().trim() || soloRojas()) {
      <app-estado-vacio class="tarjeta" variante="sin-resultados" [titulo]="soloRojas() && !busqueda().trim() ? 'No hay atenciones vencidas' : 'Ninguna atención pendiente coincide con la búsqueda'"
                        accion="Limpiar filtros" (accionar)="limpiar()" />
    } @else {
      <app-estado-vacio class="tarjeta" icono="ok" [titulo]="todas() ? 'No hay atenciones pendientes' : 'No tienes atenciones pendientes'"
                        descripcion="Las atenciones que se registran sin solución aparecen aquí hasta que alguien las cierra." />
    }
  `,
})
export class PendientesSoporteComponent implements OnInit {
  /** `?id=` (withComponentInputBinding): row to highlight, e.g. from the general Soporte table */
  readonly id = input<string | undefined>(undefined);

  private readonly auth = inject(AuthService);
  private readonly permisos = inject(PermisosService);
  private readonly soporte = inject(SoporteService);
  private readonly notificaciones = inject(NotificacionesService);
  private readonly badge = inject(PendientesSoporteService);
  private readonly resaltado = inject(ResaltadoService);
  private readonly insumos = inject(InsumosService);

  protected readonly lista = LISTA;
  protected readonly mapaPrioridad = MAPA_PRIORIDAD;
  protected readonly mapaOrigen = MAPA_ORIGEN;
  protected readonly mapaSemaforo = MAPA_SEMAFORO;
  protected readonly textoEdad = textoEdad;
  protected readonly motivoMax = MOTIVO_DEVOLUCION_MAX;

  protected readonly atenciones = signal<AtencionSoporte[]>([]);
  protected readonly cargando = signal(false);
  protected readonly error = signal(false);
  protected readonly todas = signal(false);
  protected readonly busqueda = signal('');
  /** "Vencidas primero" (default on) and "Solo vencidas" (rojo only) */
  protected readonly vencidasPrimero = signal(true);
  protected readonly soloRojas = signal(false);
  /** When the API answered (its `edad_minutos` are relative to it) and the local clock tick */
  private readonly cargadoEn = signal(Date.now());
  private readonly ahora = signal(Date.now());
  protected readonly edicion = signal<Edicion | null>(null);
  protected readonly solucion = signal('');
  /** "Guía aplicada" chosen in the Resolver form (B3) */
  protected readonly guiaResolver = signal<number | null>(null);
  /** Insumos used (only with inventario editar: the API refuses them otherwise) */
  protected readonly puedeInsumos = computed(() => this.permisos.puedeEditar('inventario'));
  protected readonly opcionesInsumo = signal<OpcionInsumo[]>([]);
  protected readonly lineasInsumo = signal<LineaInsumo[]>([]);
  protected readonly motivoDevolucion = signal('');
  protected readonly motivoValido = computed(() => motivoDevolucionValido(this.motivoDevolucion()));
  protected readonly tecnico = signal<number | null>(null);
  protected readonly tecnicos = signal<UsuarioSoporte[]>([]);
  protected readonly guardando = signal(false);
  protected readonly guardado = signal(false);

  private readonly yo = computed(() => this.auth.perfil()?.usuario_id ?? null);
  protected readonly puedeRegistrar = computed(() => this.permisos.puedeEditar('soporte_atenciones'));
  private readonly gestionVer = computed(() => this.permisos.puedeVer('soporte_gestion'));
  private readonly gestionEditar = computed(() => this.permisos.puedeEditar('soporte_gestion'));

  protected readonly interruptores = computed<InterruptorBarra[]>(() => [
    { clave: 'vencidas-primero', etiqueta: 'Vencidas primero', activo: this.vencidasPrimero(), icono: 'hora' },
    { clave: 'solo-vencidas', etiqueta: 'Solo vencidas', activo: this.soloRojas(), icono: 'alerta' },
    ...(this.gestionVer() ? [{ clave: 'todas', etiqueta: 'Todas', activo: this.todas(), chip: 'De todos los técnicos', icono: 'usuarios' }] : []),
  ]);
  protected readonly visibles = computed(() => {
    const q = normalizar(this.busqueda().trim());
    const edad = (a: AtencionSoporte): number => this.minutos(a);
    let lista = this.atenciones();
    if (q) {
      lista = lista.filter((a) =>
        normalizar([a.descripcion, this.lugar(a), a.usuario_solicitante, a.asignado_a_nombre ?? '', a.categoria].join(' ')).includes(q),
      );
    }
    if (this.soloRojas()) lista = soloVencidas(lista, edad);
    return this.vencidasPrimero() ? ordenarPorSemaforo(lista, edad) : lista;
  });

  constructor() {
    const tick = setInterval(() => this.ahora.set(Date.now()), TICK_EDAD_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(tick));
  }

  ngOnInit(): void {
    void this.cargar().then(() => this.resaltarPedida());
  }

  /** Highlights the `?id=` row; when it is not mine, management sees it under "Todas" */
  private async resaltarPedida(): Promise<void> {
    const id = idResaltado(this.id());
    if (id === null || this.error()) return;
    if (!this.atenciones().some((a) => a.id === id) && this.gestionVer() && !this.todas()) {
      this.todas.set(true);
      await this.cargar();
    }
    if (this.atenciones().some((a) => a.id === id)) this.resaltado.marcar(LISTA, id);
  }

  protected async cargar(): Promise<void> {
    this.cargando.set(true);
    this.error.set(false);
    try {
      const lista = await this.soporte.pendientes(this.todas() ? 'todos' : 'me');
      this.cargadoEn.set(Date.now());
      this.ahora.set(Date.now());
      this.atenciones.set(lista);
      if (!this.todas()) this.badge.fijar(lista.length);
    } catch {
      this.error.set(true);
    } finally {
      this.cargando.set(false);
    }
  }

  protected alternar(clave: string): void {
    if (clave === 'todas') this.alternarTodas();
    else if (clave === 'vencidas-primero') this.vencidasPrimero.update((v) => !v);
    else if (clave === 'solo-vencidas') this.soloRojas.update((v) => !v);
  }

  protected alternarTodas(): void {
    this.todas.update((t) => !t);
    this.cerrarEdicion();
    void this.cargar();
  }

  /** "Limpiar" of the bar: search and the "Todas" toggle */
  protected limpiar(): void {
    this.busqueda.set('');
    this.soloRojas.set(false);
    this.vencidasPrimero.set(true);
    if (this.todas()) this.alternarTodas();
  }

  protected lugar(a: AtencionSoporte): string {
    return a.area_nombre || a.grupo_nombre || a.area_solicitante || 'Sin área';
  }

  /** Current age: the API's `edad_minutos` plus the minutes elapsed here since it answered */
  protected minutos(a: AtencionSoporte): number {
    return edadActual(a.edad_minutos ?? 0, this.cargadoEn(), this.ahora());
  }

  protected color(a: AtencionSoporte): Semaforo {
    return semaforo(a.prioridad, this.minutos(a));
  }

  protected motivo(a: AtencionSoporte): string {
    return textoMotivo(a.motivo_pendiente);
  }

  protected acciones(a: AtencionSoporte): readonly AccionFila[] {
    const yo = this.yo();
    const resolver = this.puedeRegistrar() && (this.gestionEditar() || (yo !== null && (a.asignado_a_id === yo || a.usuario_id === yo)));
    return accionesPendiente(resolver, this.gestionEditar(), a.atencion_lab_id !== null);
  }

  protected abrir(a: AtencionSoporte, clave: string): void {
    if (clave !== 'resolver' && clave !== 'reasignar' && clave !== 'devolver') return;
    this.edicion.set({ id: a.id, tipo: clave });
    this.solucion.set('');
    this.guiaResolver.set(null);
    this.lineasInsumo.set([]);
    if (clave === 'resolver' && this.puedeInsumos()) void this.cargarInsumos();
    this.motivoDevolucion.set('');
    this.tecnico.set(a.asignado_a_id);
    if (clave === 'reasignar' && !this.tecnicos().length) void this.cargarTecnicos();
  }

  protected cerrarEdicion(): void {
    this.edicion.set(null);
  }

  protected async resolver(a: AtencionSoporte): Promise<void> {
    const solucion = this.solucion().trim();
    if (!solucion || this.guardando()) return;
    const lineas = this.lineasInsumo();
    const problema = validarLineasInsumo(lineas, new Map(this.opcionesInsumo().map((o) => [o.id, o])));
    if (problema) return this.notificaciones.aviso(problema);
    this.guardando.set(true);
    try {
      await this.soporte.resolver(a.id, solucion, lineasInsumoResolver(lineas), this.guiaResolver());
      await confirmarGuardado(this.guardado);
      this.atenciones.update((lista) => lista.filter((x) => x.id !== a.id));
      this.edicion.set(null);
      this.notificaciones.exito('Atención resuelta');
      void this.badge.refrescar(true);
    } catch (e) {
      this.notificaciones.error(e, 'No se pudo cerrar la atención');
    } finally {
      this.guardando.set(false);
    }
  }

  /** Fresh stock every time the form opens (another técnico may have used some) */
  private async cargarInsumos(): Promise<void> {
    try {
      this.opcionesInsumo.set(await this.insumos.opciones('', 500));
    } catch {
      this.opcionesInsumo.set([]);
    }
  }

  protected async devolver(a: AtencionSoporte): Promise<void> {
    const motivo = this.motivoDevolucion().trim();
    if (!motivoDevolucionValido(motivo) || this.guardando()) return;
    this.guardando.set(true);
    try {
      await this.soporte.devolver(a.id, motivo);
      await confirmarGuardado(this.guardado);
      this.atenciones.update((lista) => lista.filter((x) => x.id !== a.id));
      this.edicion.set(null);
      this.notificaciones.exito('Atención devuelta al laboratorio');
      void this.badge.refrescar(true);
    } catch (e) {
      this.notificaciones.error(e, 'No se pudo devolver la atención');
    } finally {
      this.guardando.set(false);
    }
  }

  protected async reasignar(a: AtencionSoporte): Promise<void> {
    if (this.guardando()) return;
    this.guardando.set(true);
    try {
      const nueva = await this.soporte.asignar(a.id, this.tecnico());
      await confirmarGuardado(this.guardado);
      // In "mine", a ticket given to someone else leaves the list
      const sigueAqui = this.todas() || nueva.asignado_a_id === this.yo();
      this.atenciones.update((lista) => (sigueAqui ? lista.map((x) => (x.id === a.id ? nueva : x)) : lista.filter((x) => x.id !== a.id)));
      this.edicion.set(null);
      if (sigueAqui) this.resaltado.marcar(LISTA, a.id);
      this.notificaciones.exito(nueva.asignado_a_nombre ? `Atención asignada a ${nueva.asignado_a_nombre}` : 'Atención sin asignar');
      void this.badge.refrescar(true);
    } catch (e) {
      this.notificaciones.error(e, 'No se pudo reasignar la atención');
    } finally {
      this.guardando.set(false);
    }
  }

  private async cargarTecnicos(): Promise<void> {
    try {
      this.tecnicos.set(await this.soporte.usuarios());
    } catch (e) {
      this.notificaciones.error(e, 'No se pudo cargar la lista de técnicos');
    }
  }
}
