import { Component, computed, effect, inject, input, OnInit, signal, untracked } from '@angular/core';
import { BotonGuardarDirective } from '../../compartido/boton-guardar.directive';
import { confirmarGuardado } from '../../compartido/guardado';
import { AccionFila } from '../../compartido/acciones-fila';
import { AccionesFilaComponent } from '../../compartido/acciones-fila.component';
import { FiltroBarra, InterruptorBarra } from '../../compartido/barra-filtros';
import { BarraFiltrosComponent } from '../../compartido/barra-filtros.component';
import { OpcionBuscador } from '../../compartido/buscador.component';
import { CifraDirective } from '../../compartido/cifra.directive';
import { EstadoChipComponent, EstiloEstado } from '../../compartido/estado-chip.component';
import { EsqueletoComponent } from '../../compartido/esqueleto.component';
import { faseCarga } from '../../compartido/estado-carga';
import { EstadoErrorComponent } from '../../compartido/estado-error.component';
import { EstadoVacioComponent } from '../../compartido/estado-vacio.component';
import { FechaPipe } from '../../compartido/fecha.pipe';
import { IconoComponent } from '../../compartido/icono.component';
import { ModalComponent } from '../../compartido/modal.component';
import { PageHeaderComponent } from '../../compartido/page-header.component';
import { ResaltarDirective } from '../../compartido/resaltar.directive';
import { CatalogosService } from '../../core/catalogos.service';
import { ConfirmacionService } from '../../core/confirmacion.service';
import { InventarioService } from '../../core/inventario.service';
import {
  MantenimientoService, ObjetivoMantenimiento, PlanMantenimiento, RegistroMantenimiento, SemaforoMantenimiento,
} from '../../core/mantenimiento.service';
import { NotificacionesService } from '../../core/notificaciones.service';
import { PermisosService } from '../../core/permisos.service';
import { ResaltadoService } from '../../core/resaltado.service';
import {
  BorradorPlan, borradorDe, borradorNuevo, codigoDestino, datosPlan, ESTILOS_SEMAFORO, OBJETIVOS, resumenSemaforo, SEMAFOROS,
  textoEstado, textoFrecuencia, validarPlan,
} from './mantenimiento';
import { PlanFormComponent } from './plan-form.component';
import { RegistrarMantenimientoComponent } from './registrar-mantenimiento.component';

/**
 * Mantenimiento preventivo (container): one tab per objetivo the reader may see (labs with
 * `laboratorios`, office assets with `inventario`). Plans by due date with their semáforo;
 * with `editar` of the tab's module: create, edit, pause, delete and register a maintenance.
 * Resolved lab `preventivo` tickets register automatically (DB trigger).
 * Query params: `objetivo` (tab), `plan` (bell aviso: opens its history), `nuevo` (target id
 * of a new plan, from the lab panel or the asset ficha).
 */
@Component({
  selector: 'app-mantenimiento',
  imports: [BotonGuardarDirective, CifraDirective, PageHeaderComponent, BarraFiltrosComponent, AccionesFilaComponent, EstadoChipComponent,
    EstadoVacioComponent, EsqueletoComponent, EstadoErrorComponent, FechaPipe, IconoComponent, ModalComponent, ResaltarDirective, PlanFormComponent, RegistrarMantenimientoComponent],
  template: `
    <app-page-header titulo="Mantenimiento preventivo" [descripcion]="descripcion()"
                     [accion]="puedeEditar() ? 'Nuevo plan' : ''" (accionar)="nuevo()" />

    @if (pestanas().length > 1) {
      <div class="mb-4 inline-flex rounded-full bg-superficie-3 p-0.5 text-[13px] font-semibold" role="group" aria-label="Qué se mantiene">
        @for (t of pestanas(); track t.valor) {
          <button type="button" class="min-h-9 rounded-full px-3 transition-colors motion-reduce:transition-none" [attr.aria-pressed]="objetivoActual() === t.valor"
                  [class]="objetivoActual() === t.valor ? 'bg-superficie text-texto shadow-sombra-1' : 'text-texto-2 hover:text-texto'"
                  (click)="elegirObjetivo(t.valor)">{{ t.texto }}</button>
        }
      </div>
    }

    @if (planes().length) {
      <ul class="mb-4 flex flex-wrap gap-2" aria-label="Resumen por semáforo">
        @for (s of semaforos; track s) {
          <li><app-estado-chip [estado]="s" [mapa]="estilos" [etiqueta]="estilos[s].etiqueta + ' · '"><span class="tabular-nums" [appCifra]="resumen()[s]"></span></app-estado-chip></li>
        }
      </ul>
    }

    <app-barra-filtros etiqueta="Filtros de mantenimiento" placeholder="Buscar por plan o código"
                       [(busqueda)]="busqueda" [filtros]="filtrosBarra()" [interruptores]="interruptores()"
                       (elegir)="semaforo.set($any($event.valor))" (alternar)="pausados.set(!pausados())" (limpiar)="limpiar()" />

    @if (fase() === 'cargando') {
      <app-esqueleto forma="filas" [cantidad]="5" etiqueta="Cargando planes de mantenimiento…" />
    } @else if (fase() === 'error') {
      <app-estado-error titulo="No se pudieron cargar los planes" [mensaje]="error()" [ocupado]="cargando()" (reintentar)="cargar()" />
    } @else if (visibles().length) {
      <ul class="space-y-2" aria-label="Planes de mantenimiento">
        @for (p of visibles(); track p.id) {
          <li class="tarjeta flex flex-wrap items-center gap-x-4 gap-y-2 p-3" appResaltar="mantenimiento" [resaltarId]="p.id">
            <span class="min-w-0 flex-1 basis-64">
              <span class="block font-semibold text-texto">{{ p.titulo }}</span>
              <span class="block text-[13px] text-texto-3">
                <span class="font-mono">{{ codigo(p) }}</span> · {{ frecuencia(p.frecuencia_dias) }}
              </span>
              <span class="mt-0.5 block text-[13px] text-texto-2">{{ estado(p) }}</span>
            </span>
            @if (p.activo) { <app-estado-chip [estado]="p.semaforo" [mapa]="estilos" /> }
            @else { <app-estado-chip estado="pausado" [mapa]="estiloPausado" /> }
            <span class="flex items-center gap-2">
              @if (puedeEditar()) {
                <button type="button" class="btn-secundario btn-sm" (click)="registrando.set(p)"
                        [attr.aria-label]="'Registrar mantenimiento: ' + p.titulo">Registrar</button>
              }
              <app-acciones-fila [acciones]="puedeEditar() ? accionesEditar : accionesVer" [nombre]="p.titulo" (elegir)="accion($event, p)" />
            </span>
          </li>
        }
      </ul>
    } @else {
      @if (cuentaFiltros()) {
        <app-estado-vacio class="tarjeta" variante="sin-resultados" titulo="Nada coincide con los filtros"
                          accion="Limpiar filtros" (accionar)="limpiar()" />
      } @else {
        <app-estado-vacio class="tarjeta" icono="preventivo" titulo="Aún no hay planes de mantenimiento"
                          [descripcion]="puedeEditar() ? 'Define cada cuántos días toca y te avisaremos en la campana cuando se venza. Los tickets preventivos resueltos de un laboratorio se registran solos.' : 'Cuando se creen, aparecerán aquí.'"
                          [accion]="puedeEditar() ? 'Nuevo plan' : ''" (accionar)="nuevo()" />
      }
    }

    <!-- Create / edit -->
    <app-modal [abierto]="!!borrador()" [titulo]="borrador()?.id ? 'Editar plan' : 'Nuevo plan'" ancho="lg" (cerrar)="borrador.set(null)">
      @if (borrador(); as b) {
        <app-plan-form [borrador]="b" [laboratorios]="catalogos.laboratorios()" [activos]="activos()" (guardar)="guardar()" />
      }
      <ng-container pie>
        @if (borrador()?.id) {
          <button class="btn-fantasma mr-auto text-red-700" type="button" (click)="eliminar()"><app-icono nombre="eliminar" [tamano]="16" /> Eliminar</button>
        }
        <button class="btn-secundario" type="button" (click)="borrador.set(null)">Cancelar</button>
        <button class="btn-primario" type="submit" form="form-plan" [disabled]="guardando()" [appBotonGuardar]="guardando()" [guardado]="guardado()">Guardar</button>
      </ng-container>
    </app-modal>

    <app-registrar-mantenimiento [plan]="registrando()" (cerrar)="registrando.set(null)" (registrado)="alRegistrar()" />

    <!-- History of one plan -->
    <app-modal [abierto]="!!historialDe()" [titulo]="'Historial: ' + (historialDe()?.titulo ?? '')" ancho="md" (cerrar)="historialDe.set(null)">
      @if (historialDe(); as h) {
        <p class="mb-3 text-sm text-texto-2"><span class="font-mono">{{ codigo(h) }}</span> · {{ frecuencia(h.frecuencia_dias) }} · {{ estado(h) }}</p>
        @if (h.descripcion) { <p class="mb-3 whitespace-pre-line text-sm text-texto-2">{{ h.descripcion }}</p> }
        @if (registros().length) {
          <ol class="space-y-2 text-sm">
            @for (r of registros(); track r.id) {
              <li class="rounded-md bg-superficie-2 px-3 py-2">
                <span class="font-medium text-texto">{{ r.realizado_en | fecha: 'fechaHora' }}</span>
                <span class="block text-xs text-texto-3">{{ r.usuario ?? 'Sistema' }}@if (r.atencion_id) { · desde el ticket preventivo #{{ r.atencion_id }} }</span>
                @if (r.notas) { <span class="block text-texto-2">{{ r.notas }}</span> }
              </li>
            }
          </ol>
        } @else {
          <p class="text-sm text-texto-3">Todavía no se registró ningún mantenimiento.</p>
        }
      }
    </app-modal>
  `,
})
export class MantenimientoComponent implements OnInit {
  private readonly servicio = inject(MantenimientoService);
  private readonly permisos = inject(PermisosService);
  private readonly notificaciones = inject(NotificacionesService);
  private readonly confirmacion = inject(ConfirmacionService);
  private readonly inventario = inject(InventarioService);
  private readonly resaltado = inject(ResaltadoService);
  protected readonly catalogos = inject(CatalogosService);

  /** Query params (bound by the router) */
  readonly objetivo = input<string>();
  readonly plan = input<string>();
  readonly nuevo_ = input<string>(undefined, { alias: 'nuevo' });

  protected readonly estilos = ESTILOS_SEMAFORO;
  protected readonly estiloPausado: Record<string, EstiloEstado> = { pausado: { etiqueta: 'Pausado', tono: 'neutro' } };
  protected readonly semaforos = SEMAFOROS;
  protected readonly codigo = codigoDestino;
  protected readonly estado = textoEstado;
  protected readonly frecuencia = textoFrecuencia;

  /** Tabs the reader may see (route guard: at least one) */
  protected readonly pestanas = computed(() => OBJETIVOS.filter((o) => this.permisos.puedeVer(o.modulo)));
  protected readonly objetivoActual = signal<ObjetivoMantenimiento>('laboratorio');
  protected readonly puedeEditar = computed(() => {
    const o = OBJETIVOS.find((x) => x.valor === this.objetivoActual());
    return !!o && this.permisos.puedeEditar(o.modulo);
  });

  protected readonly busqueda = signal('');
  protected readonly semaforo = signal<SemaforoMantenimiento | null>(null);
  protected readonly pausados = signal(false);

  protected readonly planes = signal<PlanMantenimiento[]>([]);
  protected readonly cargando = signal(false);
  protected readonly error = signal('');
  /** Loading -> error -> empty -> list (estado-carga.ts) */
  protected readonly fase = computed(() => faseCarga({ cargando: this.cargando(), error: this.error(), vacio: !this.visibles().length }));
  protected readonly activos = signal<OpcionBuscador[]>([]);
  protected readonly borrador = signal<BorradorPlan | null>(null);
  protected readonly registrando = signal<PlanMantenimiento | null>(null);
  protected readonly historialDe = signal<PlanMantenimiento | null>(null);
  protected readonly registros = signal<RegistroMantenimiento[]>([]);
  protected readonly guardando = signal(false);
  protected readonly guardado = signal(false);

  protected readonly accionesEditar: AccionFila[] = [
    { clave: 'historial', texto: 'Historial', icono: 'historial' },
    { clave: 'editar', texto: 'Editar', icono: 'editar' },
  ];
  protected readonly accionesVer: AccionFila[] = [{ clave: 'historial', texto: 'Historial', icono: 'historial' }];

  protected readonly filtrosBarra = computed<FiltroBarra[]>(() => [
    { clave: 'semaforo', etiqueta: 'Estado', valor: this.semaforo(), opciones: SEMAFOROS.map((s) => ({ valor: s, texto: ESTILOS_SEMAFORO[s].etiqueta })) },
  ]);
  protected readonly interruptores = computed<InterruptorBarra[]>(() => [
    { clave: 'pausados', etiqueta: 'Incluir pausados', activo: this.pausados() },
  ]);
  protected readonly cuentaFiltros = computed(() => (this.busqueda().trim() ? 1 : 0) + (this.semaforo() ? 1 : 0) + (this.pausados() ? 1 : 0));

  /** Plans after the client-side filters (search, semáforo, paused) */
  protected readonly visibles = computed(() => {
    const palabras = this.busqueda().trim().toLowerCase().split(/\s+/).filter(Boolean);
    return this.planes().filter((p) => {
      if (!this.pausados() && !p.activo) return false;
      if (this.semaforo() && (!p.activo || p.semaforo !== this.semaforo())) return false;
      const texto = `${p.titulo} ${codigoDestino(p)}`.toLowerCase();
      return palabras.every((w) => texto.includes(w));
    });
  });

  protected readonly resumen = computed(() => resumenSemaforo(this.planes()));
  protected readonly descripcion = computed(() => {
    const r = this.resumen();
    const total = this.planes().filter((p) => p.activo).length;
    return `${total} ${total === 1 ? 'plan activo' : 'planes activos'} · ${r.rojo} ${r.rojo === 1 ? 'vencido' : 'vencidos'} · ${r.amarillo} esta semana`;
  });

  constructor() {
    effect(() => {
      this.objetivoActual();
      untracked(() => void this.cargar());
    });
  }

  ngOnInit(): void {
    const pedido = this.objetivo();
    const inicial = this.pestanas().find((p) => p.valor === pedido) ?? this.pestanas()[0];
    if (inicial) this.objetivoActual.set(inicial.valor);
    if (!this.catalogos.ambientes().length) void this.catalogos.recargar('ambientes').catch(() => undefined);
    if (this.permisos.puedeEditar('inventario')) {
      this.inventario.opciones('', 500).then((lista) => this.activos.set(lista.map((a) => ({
        id: a.id, texto: a.codigo_activo, subtexto: [a.marca, a.modelo, a.area_nombre].filter(Boolean).join(' · '),
      })))).catch(() => this.activos.set([]));
    }
    const plan = Number(this.plan());
    if (plan) this.servicio.ver(plan).then((p) => {
      this.objetivoActual.set(p.objetivo);
      void this.verHistorial(p);
    }).catch((e) => this.notificaciones.error(e, 'No se encontró el plan'));
    const destino = Number(this.nuevo_());
    if (destino && this.puedeEditar()) this.borrador.set(borradorNuevo(this.objetivoActual(), destino));
  }

  protected elegirObjetivo(objetivo: ObjetivoMantenimiento): void {
    this.semaforo.set(null);
    this.objetivoActual.set(objetivo);
  }

  protected async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      this.planes.set(await this.servicio.listar({ objetivo: this.objetivoActual() }));
      this.error.set('');
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : String(e));
    } finally {
      this.cargando.set(false);
    }
  }

  protected limpiar(): void {
    this.busqueda.set('');
    this.semaforo.set(null);
    this.pausados.set(false);
  }

  protected accion(clave: string, p: PlanMantenimiento): void {
    if (clave === 'historial') void this.verHistorial(p);
    else if (clave === 'editar') this.borrador.set(borradorDe(p));
  }

  protected nuevo(): void {
    this.borrador.set(borradorNuevo(this.objetivoActual()));
  }

  protected async verHistorial(p: PlanMantenimiento): Promise<void> {
    this.registros.set([]);
    this.historialDe.set(p);
    try {
      this.registros.set(await this.servicio.registros(p.id));
    } catch (e) {
      this.notificaciones.error(e, 'No se cargó el historial');
    }
  }

  protected async guardar(): Promise<void> {
    const b = this.borrador();
    if (!b) return;
    const problema = validarPlan(b);
    if (problema) return this.notificaciones.aviso(problema);
    this.guardando.set(true);
    try {
      const datos = datosPlan(b);
      const guardado = b.id === null ? await this.servicio.crear(datos) : await this.servicio.actualizar(b.id, datos);
      this.notificaciones.exito(b.id === null ? 'Plan creado.' : 'Plan guardado.');
      await confirmarGuardado(this.guardado);
      this.borrador.set(null);
      await this.cargar();
      this.resaltado.marcar('mantenimiento', guardado.id);
    } catch (e) {
      this.notificaciones.error(e, 'No se guardó el plan');
    } finally {
      this.guardando.set(false);
    }
  }

  protected async alRegistrar(): Promise<void> {
    const plan = this.registrando();
    this.registrando.set(null);
    await this.cargar();
    if (plan) this.resaltado.marcar('mantenimiento', plan.id);
  }

  protected async eliminar(): Promise<void> {
    const b = this.borrador();
    if (!b?.id) return;
    const ok = await this.confirmacion.pedir({ titulo: 'Eliminar plan', mensaje: `"${b.titulo}" se elimina con su historial. Si solo se suspende, desmarca "Plan activo".` });
    if (!ok) return;
    try {
      await this.servicio.eliminar(b.id);
      this.borrador.set(null);
      this.notificaciones.exito('Plan eliminado.');
      await this.cargar();
    } catch (e) {
      this.notificaciones.error(e, 'No se eliminó el plan');
    }
  }
}
