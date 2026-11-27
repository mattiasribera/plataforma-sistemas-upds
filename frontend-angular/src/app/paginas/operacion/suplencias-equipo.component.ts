import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { environment } from '../../../environments/environment';
import { EsqueletoComponent } from '../../compartido/esqueleto.component';
import { faseCarga } from '../../compartido/estado-carga';
import { EstadoErrorComponent } from '../../compartido/estado-error.component';
import { IconoComponent } from '../../compartido/icono.component';
import { fechaActual } from '../../core/fechas';
import { Perfil, TurnoCodigo } from '../../core/modelos';
import { NotificacionesService } from '../../core/notificaciones.service';
import { ESTADO_SUPLENCIA, errorSolicitud, Suplencia, textoSuplencia } from '../../core/suplencias';
import { SuplenciasService } from '../../core/suplencias.service';
import { ESTILO_ESTADO_SUPLENCIA } from './suplencias-estilo';

const TURNOS: { valor: TurnoCodigo; texto: string }[] = [
  { valor: 'M', texto: 'Mañana' }, { valor: 'MD', texto: 'Mediodía' }, { valor: 'T', texto: 'Tarde' }, { valor: 'N', texto: 'Noche' },
];

interface FormNueva {
  fecha: string;
  turno: TurnoCodigo | null;
  titular_id: string | null;
  suplente_id: string | null;
  motivo: string;
}

/**
 * "Suplencias" of the Auxiliares page (module equipo editar): pending requests with Aprobar /
 * Rechazar and an optional note, "Nueva suplencia" (created already approved for anyone) and the
 * approved covers from today on, which can be cancelled. The database checks every rule (the titular
 * has that turno, the suplente is free at those hours) and its message is shown as is.
 */
@Component({
  selector: 'app-suplencias-equipo',
  imports: [FormsModule, IconoComponent, EsqueletoComponent, EstadoErrorComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <div class="grid gap-4 lg:grid-cols-2">
      <div class="tarjeta p-4">
        <h3 class="mb-2 flex items-center gap-2 font-semibold text-texto">
          Por aprobar <span class="chip bg-atencion-fondo text-atencion-texto">{{ pendientes().length }}</span>
        </h3>
        @if (fase() === 'cargando') {
          <app-esqueleto forma="filas" [cantidad]="2" etiqueta="Cargando solicitudes de suplencia…" />
        } @else if (fase() === 'error') {
          <app-estado-error titulo="No se cargaron las suplencias" [mensaje]="errorCarga()" [ocupado]="cargando()" (reintentar)="cargar()" />
        } @else {
        @for (s of pendientes(); track s.id) {
          <article class="mb-2 rounded-control border border-borde p-3">
            <p class="text-sm font-semibold text-texto">{{ texto(s) }}</p>
            <p class="text-[12.5px] text-texto-3">{{ s.motivo }} · pidió {{ s.solicitada_por || '—' }}</p>
            <input class="campo mt-2 !py-1.5 text-sm" maxlength="300" [ngModel]="notas()[s.id] ?? ''" (ngModelChange)="ponerNota(s.id, $event)"
                   placeholder="Nota (opcional)" [attr.aria-label]="'Nota para ' + texto(s)">
            <div class="mt-2 flex flex-wrap justify-end gap-2">
              <button type="button" class="btn-secundario btn-sm min-h-10 text-critico-texto" [disabled]="ocupado() === s.id" (click)="resolver(s, 'rechazar')">Rechazar</button>
              <button type="button" class="btn-primario btn-sm min-h-10" [disabled]="ocupado() === s.id" (click)="resolver(s, 'aprobar')">
                <app-icono nombre="check" [tamano]="15" /> Aprobar
              </button>
            </div>
          </article>
        } @empty {
          <p class="py-2 text-sm text-texto-2">No hay solicitudes por aprobar.</p>
        }
        }
      </div>

      <div class="tarjeta p-4">
        <h3 class="mb-2 font-semibold text-texto">Nueva suplencia</h3>
        <form class="grid gap-2 sm:grid-cols-2" (ngSubmit)="crear()" aria-label="Nueva suplencia">
          <label class="grid gap-1"><span class="etiqueta !mb-0">Fecha</span>
            <input type="date" class="campo" name="fecha" [min]="hoy" [ngModel]="form().fecha" (ngModelChange)="cambiar({ fecha: $event })"></label>
          <label class="grid gap-1"><span class="etiqueta !mb-0">Turno</span>
            <select class="campo" name="turno" [ngModel]="form().turno" (ngModelChange)="cambiar({ turno: $event })">
              <option [ngValue]="null">Elige el turno</option>
              @for (t of turnos; track t.valor) { <option [ngValue]="t.valor">{{ t.texto }}</option> }
            </select></label>
          <label class="grid gap-1"><span class="etiqueta !mb-0">¿A quién cubren?</span>
            <select class="campo" name="titular" [ngModel]="form().titular_id" (ngModelChange)="cambiar({ titular_id: $event })">
              <option [ngValue]="null">Elige a una persona</option>
              @for (p of equipo(); track p.id) { <option [ngValue]="p.id">{{ p.nombre_completo }}</option> }
            </select></label>
          <label class="grid gap-1"><span class="etiqueta !mb-0">¿Quién cubre?</span>
            <select class="campo" name="suplente" [ngModel]="form().suplente_id" (ngModelChange)="cambiar({ suplente_id: $event })">
              <option [ngValue]="null">Elige a una persona</option>
              @for (p of equipo(); track p.id) { @if (p.id !== form().titular_id) { <option [ngValue]="p.id">{{ p.nombre_completo }}</option> } }
            </select></label>
          <label class="grid gap-1 sm:col-span-2"><span class="etiqueta !mb-0">Motivo</span>
            <input class="campo" name="motivo" maxlength="300" [ngModel]="form().motivo" (ngModelChange)="cambiar({ motivo: $event })" placeholder="Ej: permiso por estudios"></label>
          @if (error()) { <p class="text-sm text-critico-texto sm:col-span-2" role="alert">{{ error() }}</p> }
          <div class="flex justify-end sm:col-span-2">
            <button type="submit" class="btn-primario min-h-10" [disabled]="guardando()"><app-icono nombre="agregar" [tamano]="15" /> Crear aprobada</button>
          </div>
        </form>
      </div>
    </div>

    <div class="tarjeta mt-4 p-4">
      <h3 class="mb-2 font-semibold text-texto">Próximas suplencias aprobadas</h3>
      @if (fase() === 'cargando') {
        <app-esqueleto forma="filas" [cantidad]="2" etiqueta="Cargando suplencias aprobadas…" />
      } @else if (fase() === 'error') {
        <!-- The error and its retry are shown once, in the requests card -->
        <p class="py-2 text-sm text-critico-texto">No se pudieron cargar las suplencias aprobadas.</p>
      } @else {
      @for (s of aprobadas(); track s.id) {
        <div class="flex flex-wrap items-center gap-2 border-b border-borde py-2 last:border-b-0">
          <span class="min-w-0 flex-1 text-sm text-texto">{{ texto(s) }} <span class="text-texto-3">· {{ s.motivo }}</span></span>
          <span class="chip" [class]="estilo[s.estado]">{{ estado[s.estado] }}</span>
          <button type="button" class="btn-fantasma btn-sm min-h-10 text-critico-texto" [disabled]="ocupado() === s.id" (click)="cancelar(s)">Cancelar</button>
        </div>
      } @empty {
        <p class="py-2 text-sm text-texto-2">No hay suplencias aprobadas desde hoy.</p>
      }
      }
    </div>
  `,
})
export class SuplenciasEquipoComponent implements OnInit {
  private readonly servicio = inject(SuplenciasService);
  private readonly notificaciones = inject(NotificacionesService);

  /** Active auxiliares and encargados (from the page) */
  readonly equipo = input.required<readonly Perfil[]>();

  protected readonly turnos = TURNOS;
  protected readonly estado = ESTADO_SUPLENCIA;
  protected readonly estilo = ESTILO_ESTADO_SUPLENCIA;
  protected readonly hoy = fechaActual(environment.zonaHoraria);
  protected readonly lista = signal<Suplencia[]>([]);
  protected readonly notas = signal<Record<number, string>>({});
  protected readonly ocupado = signal<number | null>(null);
  protected readonly guardando = signal(false);
  protected readonly error = signal('');
  /** The suplencias are being fetched */
  protected readonly cargando = signal(false);
  /** Why the last load failed ('' when it worked); `error` belongs to the form */
  protected readonly errorCarga = signal('');
  /** Loading -> error -> empty -> lists (estado-carga.ts) */
  protected readonly fase = computed(() => faseCarga({ cargando: this.cargando(), error: this.errorCarga(), vacio: !this.lista().length }));
  protected readonly form = signal<FormNueva>({ fecha: this.hoy, turno: null, titular_id: null, suplente_id: null, motivo: '' });

  protected readonly pendientes = computed(() => this.lista().filter((s) => s.estado === 'pendiente'));
  protected readonly aprobadas = computed(() => this.lista().filter((s) => s.estado === 'aprobada'));

  ngOnInit(): void {
    void this.cargar();
  }

  protected texto(s: Suplencia): string {
    return textoSuplencia(s);
  }

  protected ponerNota(id: number, nota: string): void {
    this.notas.update((n) => ({ ...n, [id]: nota }));
  }

  protected cambiar(cambio: Partial<FormNueva>): void {
    this.form.update((f) => ({ ...f, ...cambio }));
    this.error.set('');
  }

  protected async resolver(s: Suplencia, accion: 'aprobar' | 'rechazar'): Promise<void> {
    const nota = (this.notas()[s.id] ?? '').trim() || null;
    this.ocupado.set(s.id);
    try {
      await (accion === 'aprobar' ? this.servicio.aprobar(s.id, nota) : this.servicio.rechazar(s.id, nota));
      this.notificaciones.exito(accion === 'aprobar' ? 'Suplencia aprobada.' : 'Suplencia rechazada.');
    } catch (e) {
      this.notificaciones.error(e, accion === 'aprobar' ? 'No se aprobó' : 'No se rechazó');
    } finally {
      this.ocupado.set(null);
    }
    await this.cargar();
  }

  protected async cancelar(s: Suplencia): Promise<void> {
    this.ocupado.set(s.id);
    try {
      await this.servicio.cancelar(s.id);
      this.notificaciones.exito('Suplencia cancelada.');
    } catch (e) {
      this.notificaciones.error(e, 'No se canceló');
    } finally {
      this.ocupado.set(null);
    }
    await this.cargar();
  }

  protected async crear(): Promise<void> {
    const f = this.form();
    if (!f.titular_id) {
      this.error.set('Elige a quién cubren.');
      return;
    }
    const problema = errorSolicitud(f, this.hoy);
    if (problema || !f.turno || !f.suplente_id) {
      this.error.set(problema ?? 'Completa la suplencia.');
      return;
    }
    this.guardando.set(true);
    try {
      await this.servicio.crear({ fecha: f.fecha, turno: f.turno, titular_id: f.titular_id, suplente_id: f.suplente_id, motivo: f.motivo.trim() });
      this.notificaciones.exito('Suplencia creada y aprobada.');
      this.form.set({ fecha: this.hoy, turno: null, titular_id: null, suplente_id: null, motivo: '' });
      await this.cargar();
    } catch (e) {
      this.notificaciones.error(e, 'No se creó la suplencia');
    } finally {
      this.guardando.set(false);
    }
  }

  protected async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      const [pendientes, proximas] = await Promise.all([
        this.servicio.listar({ estado: 'pendiente', todas: true }),
        this.servicio.listar({ estado: 'aprobada', desde: this.hoy, todas: true }),
      ]);
      this.lista.set([...pendientes, ...proximas]);
      this.errorCarga.set('');
    } catch (e) {
      this.errorCarga.set(e instanceof Error ? e.message : String(e));
    } finally {
      this.cargando.set(false);
    }
  }
}
