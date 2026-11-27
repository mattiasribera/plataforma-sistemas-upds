import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { EstadoChipComponent } from '../../compartido/estado-chip.component';
import { EsqueletoComponent } from '../../compartido/esqueleto.component';
import { faseCarga } from '../../compartido/estado-carga';
import { EstadoErrorComponent } from '../../compartido/estado-error.component';
import { FormsModule } from '@angular/forms';
import { IconoComponent } from '../../compartido/icono.component';
import { ModalComponent } from '../../compartido/modal.component';
import { CategoriaFalla, FallaPc, HorarioTurno, Perfil, SabadoGuardar, SabadosMes, TurnoCodigo, TurnoProgramado } from '../../core/modelos';
import { CATEGORIAS_FALLA } from '../../core/tickets';
import { PermisosService } from '../../core/permisos.service';
import { SuplenciasEquipoComponent } from './suplencias-equipo.component';
import { PlanificadorSabadosComponent } from './planificador-sabados.component';
import { AsignacionesTurnoComponent, agruparTurnos, GrupoTurnos } from './asignaciones-turno.component';
import { NotificacionesService } from '../../core/notificaciones.service';
import { OperacionService, turnosDeHoy } from '../../core/operacion.service';
import { environment } from '../../../environments/environment';
import { aMinutos, fechaActual, fechaNumerica, fechaLarga, hhmm } from '../../core/fechas';
import { descargarBlob } from '../../core/exportar';
import { ConfirmacionService } from '../../core/confirmacion.service';

const NOMBRE_TURNO: Record<string, string> = { M: 'Mañana', MD: 'Mediodía', T: 'Tarde', N: 'Noche' };

/**
 * Apartado de Auxiliares (admin y encargado): el equipo con su turno actual
 * y próximo. Para cada uno se elige el turno y la fecha en que empieza a
 * correr; también el plan de los sábados (varios auxiliares por turno y
 * horario propio por fecha). Accounts and roles (who is encargado) are managed on
 * `/usuarios`.
 */
@Component({
  selector: 'app-auxiliares',
  imports: [EstadoChipComponent, EsqueletoComponent, EstadoErrorComponent, FormsModule, IconoComponent, ModalComponent, PlanificadorSabadosComponent, AsignacionesTurnoComponent, SuplenciasEquipoComponent],
  template: `
    <header class="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 class="text-2xl font-bold">Auxiliares</h1>
        <p class="mt-0.5 text-sm text-slate-600">Pon la fecha en que empiezan los nuevos turnos, elige el turno de cada auxiliar y guarda.</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <button class="btn-secundario" (click)="abrirFallas()"><app-icono nombre="mantenimiento" [tamano]="16" /> Lista de fallas</button>
        <button class="btn-secundario" (click)="abrirHorarios()"><app-icono nombre="hora" [tamano]="16" /> Horarios de turno</button>
      </div>
    </header>

    <!-- LISTA DE FALLAS (catálogo de la ficha de reparación) -->
    <app-modal [abierto]="fallasAbierto()" titulo="Lista de fallas" ancho="lg" (cerrar)="fallasAbierto.set(false)">
      <p class="mb-3 text-sm text-slate-600">Las fallas que aparecen como botones en la ficha de reparación. Ocultar una no borra lo ya registrado.</p>
      <div class="mb-4 flex flex-wrap items-end gap-2 rounded-lg bg-slate-50 p-2">
        <div class="min-w-48 flex-1">
          <label class="etiqueta" for="falla-nueva">Nueva falla</label>
          <input id="falla-nueva" class="campo" maxlength="60" [(ngModel)]="fallaNueva.nombre" placeholder="Ej: Cable HDMI suelto" (keydown.enter)="agregarFalla()">
        </div>
        <div>
          <label class="etiqueta" for="falla-cat">Grupo</label>
          <select id="falla-cat" class="campo !w-36" [(ngModel)]="fallaNueva.categoria">
            @for (c of categoriasFalla; track c.valor) { <option [value]="c.valor">{{ c.texto }}</option> }
          </select>
        </div>
        @if (editable()) { <button class="btn-primario" (click)="agregarFalla()" [disabled]="guardando()"><app-icono nombre="agregar" [tamano]="16" /> Agregar</button> }
      </div>
      <div class="max-h-[50vh] space-y-3 overflow-y-auto">
        @for (c of categoriasFalla; track c.valor) {
          @if (fallasDe(c.valor).length) {
            <div>
              <p class="mb-1 text-xs font-semibold tracking-wide text-slate-500 uppercase">{{ c.texto }}</p>
              @for (falla of fallasDe(c.valor); track falla.id) {
                <div class="flex items-center gap-2 border-b border-slate-100 py-1">
                  <span class="flex-1 text-sm" [class.text-slate-400]="!falla.activo" [class.line-through]="!falla.activo">{{ falla.nombre }}</span>
                  <select class="campo !w-32 !py-0.5 text-xs" [ngModel]="falla.categoria" (ngModelChange)="cambiarFalla(falla, { categoria: $event })" aria-label="Grupo">
                    @for (g of categoriasFalla; track g.valor) { <option [value]="g.valor">{{ g.texto }}</option> }
                  </select>
                  <button class="chip toque cursor-pointer" [class]="falla.activo ? 'bg-ok-fondo text-ok-texto' : 'bg-superficie-3 text-texto-2'"
                          (click)="cambiarFalla(falla, { activo: !falla.activo })">{{ falla.activo ? 'Visible' : 'Oculta' }}</button>
                </div>
              }
            </div>
          }
        }
      </div>
      <ng-container pie>
        <button class="btn-secundario" (click)="fallasAbierto.set(false)">Cerrar</button>
      </ng-container>
    </app-modal>

    <!-- HORARIOS DE TURNO (editables) -->
    <app-modal [abierto]="!!edicionHorarios()" titulo="Horarios de turno" ancho="md" (cerrar)="edicionHorarios.set(null)">
      @if (edicionHorarios(); as lista) {
        <p class="mb-3 text-sm text-slate-600">Hora de inicio y fin de cada turno. Se usa para saber cuándo puede cerrar el auxiliar y cuánto retraso tuvo el cierre.</p>
        <div class="space-y-2">
          @for (h of lista; track h.turno) {
            <div class="grid grid-cols-[7rem_1fr_1fr] items-center gap-2">
              <span class="font-medium">{{ nombreTurno[h.turno] }}</span>
              <input type="time" class="campo" [(ngModel)]="h.hora_inicio" [attr.aria-label]="'Inicio ' + nombreTurno[h.turno]">
              <input type="time" class="campo" [(ngModel)]="h.hora_fin" [attr.aria-label]="'Fin ' + nombreTurno[h.turno]">
            </div>
          }
        </div>
        <p class="mt-3 text-xs text-texto-3">Los cierres ya hechos conservan el horario que tenían.</p>
      }
      <ng-container pie>
        <button class="btn-secundario" (click)="edicionHorarios.set(null)">Cancelar</button>
        <button class="btn-primario" (click)="guardarHorarios()" [disabled]="guardando() || !editable()">{{ guardando() ? 'Guardando…' : 'Guardar horarios' }}</button>
      </ng-container>
    </app-modal>

    <!-- FECHA ÚNICA + GUARDAR -->
    <div class="tarjeta mb-3 flex flex-wrap items-end gap-3 p-3">
      <div>
        <label class="etiqueta" for="turnos-desde">Los nuevos turnos empiezan el</label>
        <input id="turnos-desde" type="date" class="campo !w-44" [(ngModel)]="desde">
      </div>
      @if (editable()) {
        <button class="btn-primario" (click)="guardarTurnos()" [disabled]="guardando()">
          <app-icono nombre="check" [tamano]="16" /> {{ guardando() ? 'Guardando…' : 'Guardar turnos' }}
        </button>
      }
      <p class="text-xs text-texto-3">Solo se guardan los auxiliares a los que les elegiste un turno.</p>
      <div class="ml-auto flex gap-2">
        <button class="btn-secundario btn-sm" (click)="exportar('semanal', 'xlsx')" [disabled]="!!exportando()" title="Horario semanal en Excel">
          <app-icono nombre="descargar" [tamano]="15" /> {{ exportando() === 'semanal-xlsx' ? 'Generando…' : 'Excel semanal' }}
        </button>
        <button class="btn-secundario btn-sm" (click)="exportar('semanal', 'pdf')" [disabled]="!!exportando()" title="Horario semanal en PDF">
          <app-icono nombre="descargar" [tamano]="15" /> {{ exportando() === 'semanal-pdf' ? 'Generando…' : 'PDF semanal' }}
        </button>
      </div>
    </div>

    <!-- LISTADO Y TURNOS: one surface; on phones every row becomes a card (.tabla-apilada) -->
    @if (fase() === 'cargando') {
      <app-esqueleto class="mb-8" forma="tabla" [cantidad]="5" etiqueta="Cargando auxiliares…" />
    } @else if (fase() === 'error') {
      <app-estado-error class="mb-8" titulo="No se cargaron los auxiliares" [mensaje]="error()" [ocupado]="cargando()" (reintentar)="cargar()" />
    } @else {
    <div class="superficie-lista mb-8 overflow-x-auto">
      <table class="tabla tabla-lista tabla-apilada tabla-apilada-vertical">
        <thead>
          <tr><th scope="col">Auxiliar</th><th scope="col">Turno actual</th><th scope="col">Próximo turno</th><th scope="col">Nuevo turno</th>
            <th scope="col">Sábado rotativo</th><th scope="col">Estado</th></tr>
        </thead>
        <tbody>
          @for (u of auxiliares(); track u.id) {
            <tr>
              <td>
                <span class="min-w-0">
                  <span class="block font-semibold">{{ u.nombre_completo }}</span>
                  <span class="block truncate text-xs text-texto-3">{{ u.correo }}</span>
                </span>
              </td>
              <td data-etiqueta="Turno actual">{{ textoTurno(u.id, 'actual') }}</td>
              <td data-etiqueta="Próximo turno">{{ textoTurno(u.id, 'proximo') }}</td>
              <td data-etiqueta="Nuevo turno">
                <select class="campo md:!w-36 md:!py-1" [ngModel]="elegidos()[u.id] ?? null" (ngModelChange)="elegir(u.id, $event)" [attr.aria-label]="'Nuevo turno de ' + u.nombre_completo">
                  <option [ngValue]="null">Sin cambio</option>
                  <option value="M">Mañana</option><option value="MD">Mediodía</option>
                  <option value="T">Tarde</option><option value="N">Noche</option>
                </select>
              </td>
              <td data-etiqueta="Sábado rotativo">
                <button class="chip toque w-fit cursor-pointer" [attr.aria-pressed]="u.sabado_rotativo" [class]="u.sabado_rotativo ? 'bg-indigo-100 text-indigo-700' : 'bg-superficie-3 text-texto-2'"
                        [attr.aria-label]="'Sábado rotativo de ' + u.nombre_completo" (click)="alternarSabado(u)">{{ u.sabado_rotativo ? 'Sí' : 'No' }}</button>
              </td>
              <td data-etiqueta="Estado"><app-estado-chip [estado]="u.activo ? 'activo' : 'inactivo'" /></td>
            </tr>
          } @empty {
            <tr><td colspan="6" class="py-8 text-center text-sm text-texto-3">No hay auxiliares. Sus cuentas se crean en «Usuarios».</td></tr>
          }
        </tbody>
      </table>
    </div>
    }

    <!-- SUPLENCIAS: requests to approve, direct covers and the upcoming ones -->
    @if (editable()) {
      <section class="mb-8">
        <h2 class="mb-1 text-lg font-semibold">Suplencias</h2>
        <p class="mb-2 text-sm text-texto-2">Cuando alguien no puede venir, otra persona cubre su turno ese día. Puede tener su propio turno si las horas no se cruzan.</p>
        <app-suplencias-equipo [equipo]="equipo()" />
      </section>
    }

    <!-- ASIGNACIONES DE TURNO GUARDADAS: para corregir o borrar una que se puso mal -->
    <section class="mb-8">
      <h2 class="mb-1 text-lg font-semibold">Asignaciones de turno</h2>
      <p class="mb-2 text-sm text-texto-2">Cada vez que guardas turnos queda una asignación con su fecha de inicio. Si te equivocaste, bórrala completa o quita solo a una persona: vuelve a valer el turno que tenía antes.</p>
      <app-asignaciones-turno [grupos]="asignacionesTurno()" [guardando]="guardando()"
                              (eliminarGrupo)="eliminarAsignacionTurno($event)" (eliminarTurno)="eliminarTurno($event)" />
    </section>

    <!-- ROTACIÓN DE SÁBADOS -->
    <section>
      <h2 class="mb-1 text-lg font-semibold">Rotación de sábados</h2>
      <p class="mb-2 text-sm text-texto-2">Elige el turno de cada persona en cada sábado del mes. Varios pueden cubrir el mismo turno; con el reloj cambias el horario de ese sábado.</p>
      <app-planificador-sabados [plan]="sabados()" [equipo]="equipo()" [guardando]="guardando()"
                                (mover)="moverMes($event)" (guardar)="guardarSabados($event)" (limpiar)="limpiarSabado($event)">
        <button class="btn-secundario" (click)="exportar('sabado', 'xlsx')" [disabled]="!!exportando()" title="Sábados del mes en Excel">
          <app-icono nombre="descargar" [tamano]="16" /> {{ exportando() === 'sabado-xlsx' ? 'Generando…' : 'Excel' }}
        </button>
        <button class="btn-secundario" (click)="exportar('sabado', 'pdf')" [disabled]="!!exportando()" title="Sábados del mes en PDF">
          <app-icono nombre="descargar" [tamano]="16" /> {{ exportando() === 'sabado-pdf' ? 'Generando…' : 'PDF' }}
        </button>
      </app-planificador-sabados>
    </section>
  `,
})
export class AuxiliaresComponent implements OnInit {
  private readonly confirmacion = inject(ConfirmacionService);
  private readonly permisos = inject(PermisosService);
  /** Team writes (turnos, horarios, fallas) need equipo editar; with ver the screen is read-only */
  protected readonly editable = computed(() => this.permisos.puedeEditar('equipo'));
  private readonly op = inject(OperacionService);
  private readonly notificaciones = inject(NotificacionesService);

  protected readonly nombreTurno = NOMBRE_TURNO;
  protected readonly auxiliares = signal<Perfil[]>([]);
  /** The team data is being fetched */
  protected readonly cargando = signal(false);
  /** Why the last load failed ('' when it worked) */
  protected readonly error = signal('');
  /** Loading -> error -> empty -> rows (estado-carga.ts) */
  protected readonly fase = computed(() => faseCarga({ cargando: this.cargando(), error: this.error(), vacio: !this.auxiliares().length }));
  /** Active auxiliares and encargados (suplencias and the Saturday planner) */
  protected readonly equipo = signal<Perfil[]>([]);
  /** Saturdays of the month shown in the planner */
  protected readonly sabados = signal<SabadosMes | null>(null);
  /** Month of the planner */
  private mesSabados = { anio: 0, mes: 0 };
  /** Export being generated ('semanal-xlsx', 'sabado-pdf'...) */
  protected readonly exportando = signal<string | null>(null);
  protected readonly turnosProgramados = signal<TurnoProgramado[]>([]);
  /** Turnos guardados agrupados por fecha de inicio (la más nueva primero) */
  protected readonly asignacionesTurno = computed(() =>
    agruparTurnos(this.turnosProgramados(), fechaActual(environment.zonaHoraria)));
  protected readonly guardando = signal(false);

  /** Catálogo de fallas */
  protected readonly categoriasFalla = CATEGORIAS_FALLA;
  protected readonly fallasAbierto = signal(false);
  protected fallaNueva: { nombre: string; categoria: CategoriaFalla } = { nombre: '', categoria: 'hardware' };

  /** Horarios de turno en edición (copia; null = cerrado) */
  protected readonly edicionHorarios = signal<HorarioTurno[] | null>(null);

  /** Fecha en que empiezan los nuevos turnos (una sola para todos) */
  protected desde = '';
  /** Turno nuevo elegido por auxiliar (los que no están, no cambian) */
  protected readonly elegidos = signal<Record<string, TurnoCodigo>>({});

  ngOnInit(): void {
    const [anio, mes] = fechaActual(environment.zonaHoraria).split('-').map(Number);
    this.mesSabados = { anio, mes };
    void this.cargar();
  }

  protected async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      const [aux, sabados, prog, equipo] = await Promise.all([
        this.op.listarAuxiliares(), this.op.listarSabados(this.mesSabados.anio, this.mesSabados.mes),
        this.op.listarTurnosProgramados(), this.op.listarEquipo(),
      ]);
      this.auxiliares.set(aux);
      this.equipo.set(equipo);
      this.sabados.set(sabados);
      this.turnosProgramados.set(prog);
      this.error.set('');
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : String(e));
    } finally {
      this.cargando.set(false);
    }
  }

  protected fallasDe(categoria: CategoriaFalla): FallaPc[] {
    return this.op.fallas().filter((f) => f.categoria === categoria);
  }

  protected async abrirFallas(): Promise<void> {
    try {
      await this.op.cargarFallas();
      this.fallasAbierto.set(true);
    } catch (e) {
      this.notificaciones.error(e, 'No se cargó la lista de fallas');
    }
  }

  protected async agregarFalla(): Promise<void> {
    // Pressing Enter twice in a row does not add the same fault twice
    if (this.guardando()) return;
    const nombre = this.fallaNueva.nombre.trim();
    if (nombre.length < 2) return this.notificaciones.aviso('Escribe el nombre de la falla.');
    if (this.op.fallas().some((f) => f.nombre.trim().toLowerCase() === nombre.toLowerCase())) {
      return this.notificaciones.aviso('Esa falla ya está en la lista.');
    }
    this.guardando.set(true);
    try {
      await this.op.agregarFalla(nombre, this.fallaNueva.categoria);
      this.fallaNueva = { nombre: '', categoria: this.fallaNueva.categoria };
      this.notificaciones.exito(`"${nombre}" agregada a la lista.`);
    } catch (e) {
      this.notificaciones.error(e, 'No se agregó');
    } finally {
      this.guardando.set(false);
    }
  }

  protected async cambiarFalla(falla: FallaPc, cambios: Partial<Pick<FallaPc, 'categoria' | 'activo'>>): Promise<void> {
    try {
      await this.op.actualizarFalla(falla.id, cambios);
    } catch (e) {
      this.notificaciones.error(e, 'No se guardó');
    }
  }

  protected async abrirHorarios(): Promise<void> {
    try {
      const lista = await this.op.cargarHorarios();
      this.edicionHorarios.set(lista.map((h) => ({ ...h, hora_inicio: hhmm(h.hora_inicio), hora_fin: hhmm(h.hora_fin) })));
    } catch (e) {
      this.notificaciones.error(e, 'No se cargaron los horarios');
    }
  }

  protected async guardarHorarios(): Promise<void> {
    const lista = this.edicionHorarios();
    if (!lista) return;
    const mal = lista.find((h) => !h.hora_inicio || !h.hora_fin || aMinutos(h.hora_fin) <= aMinutos(h.hora_inicio));
    if (mal) return this.notificaciones.aviso(`${NOMBRE_TURNO[mal.turno]}: la hora de fin debe ser después de la de inicio.`);
    this.guardando.set(true);
    try {
      await this.op.guardarHorarios(lista);
      this.edicionHorarios.set(null);
      this.notificaciones.exito('Horarios de turno guardados.');
    } catch (e) {
      this.notificaciones.error(e, 'No se guardaron los horarios');
    } finally {
      this.guardando.set(false);
    }
  }

  protected elegir(perfilId: string, turno: TurnoCodigo | null): void {
    this.elegidos.update((e) => {
      const copia = { ...e };
      if (turno) copia[perfilId] = turno;
      else delete copia[perfilId];
      return copia;
    });
  }

  /** Texto del turno vigente o del próximo de un auxiliar, con la fecha en que empieza */
  protected textoTurno(perfilId: string, cual: 'actual' | 'proximo'): string {
    const { actual, proximo } = turnosDeHoy(this.turnosProgramados(), perfilId, fechaActual(environment.zonaHoraria));
    const t = cual === 'actual' ? actual : proximo;
    if (!t) return cual === 'actual' ? 'Sin turno' : '—';
    return `${NOMBRE_TURNO[t.turno]} · desde ${fechaNumerica(t.desde)}`;
  }

  /** Borra toda la asignación de una fecha (por si se guardó mal) */
  protected async eliminarAsignacionTurno(g: GrupoTurnos): Promise<void> {
    if (!(await this.confirmacion.pedir({ titulo: '¿Eliminar toda la asignación de turnos?', mensaje: `Se borra la asignación desde el ${fechaLarga(g.desde)} (${g.turnos.length} persona(s)).`,
      consecuencias: ['Cada uno vuelve al turno que tenía antes de esa fecha.'], aceptar: 'Sí, eliminar la asignación' }))) return;
    await this.borrarTurnos(g.turnos.map((t) => t.id), 'Asignación eliminada.');
  }

  /** Quita solo a una persona de una asignación */
  protected async eliminarTurno(t: TurnoProgramado): Promise<void> {
    if (!(await this.confirmacion.pedir({ titulo: '¿Quitar este turno?', mensaje: `Se quita a ${t.perfil?.nombre_completo || 'esta persona'} de la asignación del ${fechaLarga(t.desde)}.`,
      consecuencias: ['Vuelve al turno que tenía antes de esa fecha.'], aceptar: 'Sí, quitar' }))) return;
    await this.borrarTurnos([t.id], 'Turno quitado.');
  }

  private async borrarTurnos(ids: number[], mensaje: string): Promise<void> {
    this.guardando.set(true);
    try {
      await this.op.eliminarTurnosProgramados(ids);
      this.notificaciones.exito(mensaje);
      await this.cargar();
    } catch (e) {
      this.notificaciones.error(e, 'No se eliminó');
    } finally {
      this.guardando.set(false);
    }
  }

  /** Guarda de una vez los turnos elegidos, todos desde la misma fecha */
  protected async guardarTurnos(): Promise<void> {
    const filas = Object.entries(this.elegidos()).map(([perfil_id, turno]) => ({ perfil_id, turno }));
    if (!this.desde) return this.notificaciones.aviso('Pon la fecha en que empiezan los nuevos turnos.');
    if (!filas.length) return this.notificaciones.aviso('Elige el nuevo turno de al menos un auxiliar.');
    this.guardando.set(true);
    try {
      await this.op.programarTurnos(filas, this.desde);
      this.elegidos.set({});
      this.notificaciones.exito(filas.length === 1 ? 'Turno guardado.' : `${filas.length} turnos guardados.`);
      await this.cargar();
    } catch (e) {
      this.notificaciones.error(e, 'No se programó el turno');
    } finally {
      this.guardando.set(false);
    }
  }

  protected async alternarSabado(u: Perfil): Promise<void> {
    try {
      await this.op.asignarTurno(u.id, (u.turno_habitual ?? null) as TurnoCodigo | null, !u.sabado_rotativo);
      await this.cargar();
    } catch (e) {
      this.notificaciones.error(e);
    }
  }

  private async cargarSabados(): Promise<void> {
    try {
      this.sabados.set(await this.op.listarSabados(this.mesSabados.anio, this.mesSabados.mes));
    } catch (e) {
      this.notificaciones.error(e, 'No se cargaron los sábados');
    }
  }

  protected async moverMes({ paso, pendientes }: { paso: number; pendientes: number }): Promise<void> {
    if (pendientes && !(await this.confirmacion.pedir({ titulo: '¿Cambiar de mes?', mensaje: `Hay ${pendientes} sábado(s) sin guardar.`, consecuencias: ['Se pierden esos cambios.'], aceptar: 'Sí, cambiar de mes' }))) return;
    const indice = this.mesSabados.anio * 12 + (this.mesSabados.mes - 1) + paso;
    this.mesSabados = { anio: Math.floor(indice / 12), mes: (indice % 12) + 1 };
    this.sabados.set(null);
    await this.cargarSabados();
  }

  /** Saves every changed Saturday (each PUT replaces the whole date) */
  protected async guardarSabados(planes: SabadoGuardar[]): Promise<void> {
    for (const p of planes) {
      const mal = p.turnos.find((t) => t.hora_inicio !== undefined && (!t.hora_inicio || !t.hora_fin || aMinutos(t.hora_fin) <= aMinutos(t.hora_inicio)));
      if (mal) return this.notificaciones.aviso(`Sábado ${fechaNumerica(p.fecha)}, ${NOMBRE_TURNO[mal.turno]}: la hora de fin debe ser después de la de inicio.`);
    }
    this.guardando.set(true);
    try {
      for (const p of planes) await this.op.guardarSabado(p);
      this.notificaciones.exito(planes.length === 1 ? 'Sábado guardado.' : `${planes.length} sábados guardados.`);
    } catch (e) {
      this.notificaciones.error(e, 'No se guardaron los sábados');
    } finally {
      this.guardando.set(false);
      await this.cargarSabados();
    }
  }

  protected async limpiarSabado(fecha: string): Promise<void> {
    if (!(await this.confirmacion.pedir({ titulo: '¿Limpiar este sábado?', mensaje: `Se limpia el sábado ${fechaNumerica(fecha)}.`, consecuencias: ['Se quitan sus auxiliares, su horario propio y su nota.'], aceptar: 'Sí, limpiar' }))) return;
    try {
      await this.op.limpiarSabado(fecha);
      this.notificaciones.exito(`Sábado ${fechaNumerica(fecha)} limpio.`);
      await this.cargarSabados();
    } catch (e) {
      this.notificaciones.error(e, 'No se limpió el sábado');
    }
  }

  /** Downloads the weekly schedule or this month's Saturdays as XLSX/PDF */
  protected async exportar(tipo: 'semanal' | 'sabado', formato: 'xlsx' | 'pdf'): Promise<void> {
    const { anio, mes } = this.mesSabados;
    this.exportando.set(`${tipo}-${formato}`);
    try {
      const blob = await this.op.exportarHorarios(formato, tipo, anio, mes);
      const nombre = tipo === 'semanal' ? 'horarios_semanales' : `sabados_${anio}-${String(mes).padStart(2, '0')}`;
      descargarBlob(`${nombre}.${formato}`, blob);
    } catch (e) {
      this.notificaciones.error(e, 'No se pudo exportar el archivo');
    } finally {
      this.exportando.set(null);
    }
  }
}
