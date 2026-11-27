import { ChangeDetectionStrategy, Component, computed, effect, inject, input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IconoComponent } from '../../compartido/icono.component';
import { Perfil, TurnoCodigo } from '../../core/modelos';
import { NotificacionesService } from '../../core/notificaciones.service';
import { OperacionService } from '../../core/operacion.service';
import {
  ESTADO_SUPLENCIA, errorSolicitud, etiquetaTurnoHoy, FormSolicitud, puedeCancelar, Suplencia, textoSuplencia, TurnoHoy,
} from '../../core/suplencias';
import { SuplenciasService } from '../../core/suplencias.service';
import { ESTILO_ESTADO_SUPLENCIA } from './suplencias-estilo';

/**
 * "Suplencias" of Mi turno: "Pedir suplencia" (date, one of the own turnos of that date, who covers
 * and why) and "Mis solicitudes" (covers where the user is titular, suplente or requester, from today
 * on) with "Cancelar" for a pending own request. An approved cover appears in the turno switch above.
 */
@Component({
  selector: 'app-suplencias-turno',
  imports: [FormsModule, IconoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <section class="rounded-tarjeta bg-superficie p-4 shadow-sombra-1 sm:p-5" aria-labelledby="suplencias-titulo">
      <div class="mb-2 flex items-center gap-3">
        <h2 id="suplencias-titulo" class="font-titulo text-[17px] font-bold text-texto">Suplencias</h2>
        @if (puedeEditar() && !abierto()) {
          <button type="button" class="btn-secundario btn-sm ml-auto min-h-10" (click)="abrir()">
            <app-icono nombre="ceder" [tamano]="15" /> Pedir suplencia
          </button>
        }
      </div>

      @if (abierto()) {
        <form class="mb-3 grid gap-3 rounded-control bg-superficie-2 p-3 sm:grid-cols-2" (ngSubmit)="pedir()" aria-label="Pedir suplencia">
          <label class="grid gap-1">
            <span class="etiqueta !mb-0">Fecha</span>
            <input type="date" class="campo" name="fecha" [min]="fecha()" [ngModel]="form().fecha" (ngModelChange)="cambiarFecha($event)" required>
          </label>
          <div class="grid gap-1">
            <span class="etiqueta !mb-0">Turno que necesitas cubrir</span>
            @if (cargandoTurnos()) {
              <p class="text-sm text-texto-3" role="status">Buscando tus turnos…</p>
            } @else if (misTurnos().length) {
              <div class="flex flex-wrap gap-1.5">
                @for (t of misTurnos(); track t.turno) {
                  <button type="button" class="min-h-9 rounded-full border px-3 text-[13px] font-medium transition"
                          [class]="form().turno === t.turno ? 'border-acento bg-acento-suave text-acento-texto' : 'border-borde text-texto-2 hover:bg-superficie-3'"
                          [attr.aria-pressed]="form().turno === t.turno" (click)="cambiar({ turno: t.turno })">{{ etiqueta(t) }}</button>
                }
              </div>
            } @else {
              <p class="text-sm text-texto-2">Ese día no tienes turno propio.</p>
            }
          </div>
          <label class="grid gap-1">
            <span class="etiqueta !mb-0">¿Quién te cubre?</span>
            <select class="campo" name="suplente" [ngModel]="form().suplente_id" (ngModelChange)="cambiar({ suplente_id: $event })">
              <option [ngValue]="null">Elige a una persona</option>
              @for (p of companeros(); track p.id) { <option [ngValue]="p.id">{{ p.nombre_completo }}</option> }
            </select>
          </label>
          <label class="grid gap-1">
            <span class="etiqueta !mb-0">Motivo</span>
            <input class="campo" name="motivo" maxlength="300" [ngModel]="form().motivo" (ngModelChange)="cambiar({ motivo: $event })" placeholder="Ej: cita médica">
          </label>
          @if (error()) { <p class="text-sm text-critico-texto sm:col-span-2" role="alert">{{ error() }}</p> }
          <div class="flex flex-wrap justify-end gap-2 sm:col-span-2">
            <button type="button" class="btn-fantasma min-h-10" (click)="abierto.set(false)">Cancelar</button>
            <button type="submit" class="btn-primario min-h-10" [disabled]="guardando()">Enviar solicitud</button>
          </div>
        </form>
      }

      <h3 class="mb-1 text-[13px] font-semibold text-texto-2">Mis solicitudes</h3>
      @if (mias().length) {
        <ul class="-mx-2 grid gap-0.5">
          @for (s of mias(); track s.id) {
            <li class="grid min-h-12 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-control px-2 py-2">
              <span class="min-w-0">
                <b class="block text-[14px] font-semibold text-texto">{{ texto(s) }}</b>
                <small class="block text-[12.5px] text-texto-3">{{ s.motivo }}@if (s.nota_resolucion) { · {{ s.nota_resolucion }} }</small>
              </span>
              <span class="flex items-center gap-2">
                <span class="chip" [class]="estilo[s.estado]">{{ estado[s.estado] }}</span>
                @if (puedeEditar() && cancelable(s)) {
                  <button type="button" class="btn-fantasma btn-sm min-h-10 text-critico-texto" (click)="cancelar(s)">Cancelar</button>
                }
              </span>
            </li>
          }
        </ul>
      } @else {
        <p class="py-2 text-sm text-texto-2">No tienes suplencias desde hoy.</p>
      }
    </section>
  `,
})
export class SuplenciasTurnoComponent implements OnInit {
  private readonly servicio = inject(SuplenciasService);
  private readonly op = inject(OperacionService);
  private readonly notificaciones = inject(NotificacionesService);

  /** Today (La Paz), 'YYYY-MM-DD' */
  readonly fecha = input.required<string>();
  /** Today's turnos of the user (from `GET /mi-turno`) */
  readonly turnosHoy = input.required<readonly TurnoHoy[]>();
  readonly perfilId = input.required<string>();
  readonly puedeEditar = input(false);

  protected readonly estado = ESTADO_SUPLENCIA;
  protected readonly estilo = ESTILO_ESTADO_SUPLENCIA;
  protected readonly abierto = signal(false);
  protected readonly guardando = signal(false);
  protected readonly cargandoTurnos = signal(false);
  protected readonly error = signal('');
  protected readonly mias = signal<Suplencia[]>([]);
  private readonly equipo = signal<Perfil[]>([]);
  /** Own turnos of the chosen date (covered ones can not be passed on) */
  protected readonly misTurnos = signal<TurnoHoy[]>([]);
  protected readonly form = signal<FormSolicitud>({ fecha: '', turno: null, suplente_id: null, motivo: '' });

  protected readonly companeros = computed(() => this.equipo().filter((p) => p.id !== this.perfilId()));

  /** Approvals arrive with the page refresh: the list follows today's turnos */
  private readonly recargar = effect(() => {
    this.turnosHoy();
    void this.cargarMias();
  });

  ngOnInit(): void {
    this.op.listarEquipo().then((l) => this.equipo.set(l)).catch(() => this.equipo.set([]));
  }

  protected etiqueta(t: TurnoHoy): string {
    return etiquetaTurnoHoy(t);
  }

  protected texto(s: Suplencia): string {
    return textoSuplencia(s);
  }

  protected cancelable(s: Suplencia): boolean {
    return puedeCancelar(s, this.perfilId(), false);
  }

  protected abrir(): void {
    this.error.set('');
    this.form.set({ fecha: this.fecha(), turno: null, suplente_id: null, motivo: '' });
    this.ponerTurnos(this.turnosHoy());
    this.abierto.set(true);
  }

  protected cambiar(cambio: Partial<FormSolicitud>): void {
    this.form.update((f) => ({ ...f, ...cambio }));
    this.error.set('');
  }

  protected async cambiarFecha(fecha: string): Promise<void> {
    this.cambiar({ fecha, turno: null });
    if (!fecha) return;
    if (fecha === this.fecha()) {
      this.ponerTurnos(this.turnosHoy());
      return;
    }
    this.cargandoTurnos.set(true);
    try {
      const dia = await this.op.turnoDelDia(null, fecha);
      if (this.form().fecha === fecha) this.ponerTurnos(dia.turnos ?? []);
    } catch {
      this.misTurnos.set([]);
    } finally {
      this.cargandoTurnos.set(false);
    }
  }

  protected async pedir(): Promise<void> {
    const f = this.form();
    const problema = errorSolicitud(f, this.fecha());
    if (problema || !f.turno || !f.suplente_id) {
      this.error.set(problema ?? 'Completa la solicitud.');
      return;
    }
    this.guardando.set(true);
    try {
      await this.servicio.crear({ fecha: f.fecha, turno: f.turno, suplente_id: f.suplente_id, motivo: f.motivo.trim() });
      this.notificaciones.exito('Solicitud enviada: el encargado la revisará.');
      this.abierto.set(false);
      await this.cargarMias();
    } catch (e) {
      this.notificaciones.error(e, 'No se envió la solicitud');
    } finally {
      this.guardando.set(false);
    }
  }

  protected async cancelar(s: Suplencia): Promise<void> {
    try {
      await this.servicio.cancelar(s.id);
      this.notificaciones.exito('Solicitud cancelada.');
    } catch (e) {
      this.notificaciones.error(e, 'No se canceló');
    }
    await this.cargarMias();
  }

  private ponerTurnos(turnos: readonly TurnoHoy[]): void {
    const propios = turnos.filter((t) => t.origen === 'propio');
    this.misTurnos.set(propios);
    if (propios.length === 1) this.cambiar({ turno: propios[0].turno as TurnoCodigo });
  }

  private async cargarMias(): Promise<void> {
    try {
      this.mias.set(await this.servicio.listar({ desde: this.fecha() }));
    } catch {
      this.mias.set([]);
    }
  }
}
