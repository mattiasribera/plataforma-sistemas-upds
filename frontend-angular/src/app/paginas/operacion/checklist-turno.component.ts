import {
  ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, input, linkedSignal, OnInit, output, signal, untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconoComponent } from '../../compartido/icono.component';
import { AuthService } from '../../core/auth.service';
import { ChecklistItem, ChecklistService, ClaveBorrador, TipoChecklist } from '../../core/checklist.service';
import { BloqueLab } from '../../core/mi-turno.service';
import { TurnoCodigo } from '../../core/modelos';
import { NotificacionesService } from '../../core/notificaciones.service';
import { OperacionService } from '../../core/operacion.service';
import {
  claveCola, Cola, combinar, completo, conCambio, estadoItem, EstadoItem, problemas, quitarDeCola, REINTENTO_MS, RespuestaBorrador,
  Respuestas, respuestasDe,
} from './checklist-borrador';

function leerCola(clave: string): Cola {
  try {
    const crudo = localStorage.getItem(clave);
    return crudo ? (JSON.parse(crudo) as Cola) : {};
  } catch {
    return {};
  }
}

function escribirCola(clave: string, cola: Cola): void {
  try {
    if (Object.keys(cola).length) localStorage.setItem(clave, JSON.stringify(cola));
    else localStorage.removeItem(clave);
  } catch {
    // Private mode or full storage: the queue still works for this visit
  }
}

/**
 * Opening/closing checklist of Mi turno (feature checklist-autoguardado). Same points as the A2
 * checklist of the ticket form (`GET /checklist-items`). Every tap ("Bien" / "Problema" + note)
 * is stored at once in my server draft (`PUT /lab-checklists/borrador/respuestas/{item}`), so a
 * reload restores it; a failed send stays queued on this device and is retried (next change,
 * `online`, every 30 s while queued). When every point has an answer, one tap saves the open/close
 * ticket and confirms the draft: each "Problema" becomes one lab ticket, exactly once.
 */
@Component({
  selector: 'app-checklist-turno',
  imports: [RouterLink, IconoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <section class="rounded-tarjeta bg-superficie p-4 shadow-sombra-1 sm:p-5" aria-labelledby="checklist-turno-titulo">
      <div class="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 id="checklist-turno-titulo" class="font-titulo text-[17px] font-bold text-texto">
          {{ tipo() === 'apertura' ? 'Apertura' : 'Cierre' }}@if (lab(); as l) { de <span class="font-mono">{{ l.codigo }}</span> }
        </h2>
        <div class="ml-auto flex rounded-full bg-superficie-3 p-0.5 text-[13px] font-semibold" role="group" aria-label="Checklist">
          @for (t of tipos; track t.valor) {
            <button type="button" class="min-h-9 rounded-full px-3 transition-colors" [attr.aria-pressed]="tipo() === t.valor"
                    [class]="tipo() === t.valor ? 'bg-superficie text-texto shadow-sombra-1' : 'text-texto-2 hover:text-texto'"
                    (click)="tipo.set(t.valor)">{{ t.texto }}</button>
          }
        </div>
      </div>

      @if (pendientes().length) {
        @if (pendientes().length > 1) {
          <label class="mb-3 flex items-center gap-2 text-[13px] text-texto-2">
            <span class="shrink-0">Laboratorio</span>
            <select class="campo !w-auto !py-1.5 font-mono" [value]="lab()?.id" (change)="elegirLab($event)">
              @for (l of pendientes(); track l.id) { <option [value]="l.id">{{ l.codigo }}</option> }
            </select>
            <span class="text-texto-3">· {{ pendientes().length }} sin {{ tipo() === 'apertura' ? 'abrir' : 'cerrar' }}</span>
          </label>
        }

        @if (items().length) {
          <div class="mb-3 flex items-center gap-3 text-[13.5px] text-texto-2">
            <span><span class="font-mono font-semibold text-texto">{{ hechos() }}</span> de {{ items().length }} revisados</span>
            <span class="h-2 flex-1 overflow-hidden rounded-full bg-superficie-3" aria-hidden="true">
              <i class="check-barra block h-full rounded-full bg-ok-punto" [style.width.%]="(hechos() / items().length) * 100"></i>
            </span>
          </div>
          <ul class="grid gap-2">
            @for (item of items(); track item.id) {
              @let r = respuestas()[item.id];
              @let estado = estadoDe(item.id);
              <li class="rounded-[14px] px-3 py-2.5 transition-colors"
                  [class]="r ? (r.ok ? 'bg-ok-fondo' : 'bg-critico-fondo') : 'bg-superficie-2'">
                <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <span class="min-w-0 flex-1 basis-48">
                    <b class="block text-[14.5px] leading-snug font-semibold text-texto">{{ item.texto }}</b>
                    @if (item.ayuda) { <small class="block text-[13px] text-texto-3">{{ item.ayuda }}</small> }
                  </span>
                  <span class="flex shrink-0 gap-1.5" role="group" [attr.aria-label]="'Resultado de ' + item.texto">
                    <button type="button" class="min-h-11 rounded-full px-3.5 text-[13.5px] font-semibold transition-colors"
                            [class]="r?.ok === true ? 'bg-ok-punto text-superficie' : 'bg-superficie text-texto-2 ring-1 ring-borde-fuerte ring-inset'"
                            [attr.aria-pressed]="r?.ok === true" [disabled]="guardando()" (click)="marcar(item, true)">Bien</button>
                    <button type="button" class="min-h-11 rounded-full px-3.5 text-[13.5px] font-semibold transition-colors"
                            [class]="r?.ok === false ? 'bg-critico-punto text-superficie' : 'bg-superficie text-texto-2 ring-1 ring-borde-fuerte ring-inset'"
                            [attr.aria-pressed]="r?.ok === false" [disabled]="guardando()" (click)="marcar(item, false)">Problema</button>
                  </span>
                </div>
                @if (r && !r.ok) {
                  <label class="mt-2 block">
                    <span class="sr-only">Nota del problema: {{ item.texto }}</span>
                    <input class="campo !py-1.5 text-[13.5px]" type="text" maxlength="300" placeholder="¿Qué pasa? (opcional)"
                           [value]="r.nota ?? ''" [disabled]="guardando()" (change)="anotar(item, $any($event.target).value)">
                  </label>
                }
                @if (estado !== 'sin-responder') {
                  <p class="mt-1 text-right text-[12px] font-medium" aria-live="polite"
                     [class]="estado === 'guardado' ? 'text-ok-texto' : 'text-atencion-texto'">
                    {{ estado === 'guardado' ? '✓ Guardado' : 'Pendiente de guardar' }}
                  </p>
                }
              </li>
            }
          </ul>

          @if (listo()) {
            <div class="mt-3 flex flex-wrap items-center gap-3 rounded-[14px] px-4 py-3 text-[14px] text-texto" role="status"
                 [class]="cantidadProblemas() ? 'bg-atencion-fondo' : 'bg-ok-fondo'">
              <app-icono [nombre]="cantidadProblemas() ? 'alerta' : 'ok'" [tamano]="20"
                         [class]="cantidadProblemas() ? 'text-atencion-texto' : 'text-ok-texto'" />
              <span class="min-w-0 flex-1">
                @if (cantidadProblemas(); as n) {
                  <b>Revisado.</b> {{ n === 1 ? 'El problema se reportará' : 'Los ' + n + ' problemas se reportarán' }} como atención al guardar.
                } @else {
                  <b>¡Listo!</b> Todos los puntos están bien.
                }
              </span>
              <button type="button" class="btn-primario min-h-11" (click)="guardar()" [disabled]="guardando()">
                {{ guardando() ? 'Guardando…' : 'Guardar ' + (tipo() === 'apertura' ? 'apertura' : 'cierre') }}
              </button>
            </div>
          }
        } @else if (cargando()) {
          <p class="text-sm text-texto-3" role="status">Cargando el checklist…</p>
        } @else {
          <p class="text-sm text-texto-3">No hay puntos configurados para este checklist.</p>
        }

        @if (lab(); as l) {
          <p class="mt-3 text-[13px] text-texto-3">
            ¿Necesitas más detalle?
            <a class="font-semibold text-acento-texto underline-offset-2 hover:underline" [routerLink]="['/atenciones']"
               [queryParams]="{ lab: l.id, nuevo: 1, tipo: tipo() === 'apertura' ? 'apertura_lab' : 'cierre_lab' }">Usa el formulario completo</a>
          </p>
        }
      } @else {
        <p class="flex items-center gap-2 rounded-[14px] bg-superficie-2 px-4 py-3 text-sm text-texto-2">
          <app-icono nombre="ok" [tamano]="18" class="text-ok-texto" />
          {{ tipo() === 'apertura' ? 'Todos los laboratorios tienen su apertura de este turno.' : 'Todos los laboratorios tienen su cierre de este turno.' }}
        </p>
      }
    </section>
  `,
})
export class ChecklistTurnoComponent implements OnInit {
  private readonly checklist = inject(ChecklistService);
  private readonly operacion = inject(OperacionService);
  private readonly notificaciones = inject(NotificacionesService);
  private readonly auth = inject(AuthService);

  readonly labs = input.required<readonly BloqueLab[]>();
  readonly fecha = input.required<string>();
  /** Turno of today's tickets (`turno_referencia`) */
  readonly turno = input.required<TurnoCodigo>();
  /** Which checklist to show first */
  readonly tipoSugerido = input<TipoChecklist>('apertura');
  /** A ticket was saved: the page reloads Mi turno */
  readonly guardado = output<void>();

  protected readonly tipos: { valor: TipoChecklist; texto: string }[] = [
    { valor: 'apertura', texto: 'Apertura' },
    { valor: 'cierre', texto: 'Cierre' },
  ];

  protected readonly tipo = linkedSignal(() => this.tipoSugerido());
  private readonly todos = signal<ChecklistItem[]>([]);
  protected readonly cargando = signal(true);
  protected readonly guardando = signal(false);

  /** Labs still without this turno's apertura (or cierre) */
  protected readonly pendientes = computed(() =>
    this.labs().filter((l) => (this.tipo() === 'apertura' ? !l.apertura : !l.cierre_lab)));

  private readonly elegido = signal<number | null>(null);
  protected readonly lab = computed(() => {
    const lista = this.pendientes();
    return lista.find((l) => l.id === this.elegido()) ?? lista[0] ?? null;
  });

  protected readonly items = computed(() => this.todos().filter((i) => i.tipo === this.tipo()));
  private readonly idsItems = computed(() => this.items().map((i) => i.id));

  private readonly clave = computed<ClaveBorrador | null>(() => {
    const l = this.lab();
    return l ? { ambiente_id: l.id, tipo: this.tipo(), turno: this.turno() } : null;
  });
  private readonly claveLocal = computed(() => {
    const c = this.clave();
    return c ? claveCola(this.fecha(), c.turno, c.ambiente_id, c.tipo) : null;
  });

  /** What the server draft holds, and the changes still on their way */
  private readonly servidor = signal<Respuestas>({});
  private readonly cola = signal<Cola>({});
  protected readonly respuestas = computed(() => combinar(this.servidor(), this.cola()));

  protected readonly hechos = computed(() => this.idsItems().filter((id) => this.respuestas()[id]).length);
  protected readonly listo = computed(() => completo(this.idsItems(), this.respuestas()));
  protected readonly cantidadProblemas = computed(() => problemas(this.idsItems(), this.respuestas()));

  /** Ticket already created for a draft whose confirm failed: the next tap only confirms */
  private readonly ticketsCreados = new Map<string, number>();
  private reintento: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    // Load my draft whenever the lab or the tipo changes
    effect(() => {
      const clave = this.clave();
      const local = this.claveLocal();
      untracked(() => void this.cargarBorrador(clave, local));
    });
    const alVolver = (): void => void this.reintentar();
    window.addEventListener('online', alVolver);
    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener('online', alVolver);
      if (this.reintento) clearTimeout(this.reintento);
    });
  }

  ngOnInit(): void {
    this.checklist.items()
      .then((l) => this.todos.set(l))
      .catch(() => this.todos.set([]))
      .finally(() => this.cargando.set(false));
  }

  protected estadoDe(itemId: number): EstadoItem {
    return estadoItem(itemId, this.servidor(), this.cola());
  }

  protected elegirLab(e: Event): void {
    this.elegido.set(Number((e.target as HTMLSelectElement).value));
  }

  private async cargarBorrador(clave: ClaveBorrador | null, local: string | null): Promise<void> {
    this.servidor.set({});
    this.cola.set(local ? leerCola(local) : {});
    if (!clave) return;
    try {
      const borrador = await this.checklist.borrador(clave);
      if (this.claveLocal() !== local) return; // another lab or tipo was chosen meanwhile
      this.servidor.set(respuestasDe(borrador));
    } catch {
      // Offline: the local queue is shown; it is sent when the connection returns
    }
    void this.reintentar();
  }

  /** Tapping the pressed choice again un-answers the point */
  protected marcar(item: ChecklistItem, ok: boolean): void {
    const actual = this.respuestas()[item.id];
    const cambio: RespuestaBorrador | null = actual?.ok === ok ? null : { ok, nota: ok ? null : (actual?.nota ?? null) };
    this.encolar(item.id, cambio);
  }

  protected anotar(item: ChecklistItem, texto: string): void {
    const actual = this.respuestas()[item.id];
    const nota = texto.trim() || null;
    if (!actual || actual.ok || actual.nota === nota) return;
    this.encolar(item.id, { ok: false, nota });
  }

  private encolar(itemId: number, cambio: RespuestaBorrador | null): void {
    const local = this.claveLocal();
    if (!local) return;
    this.cola.update((c) => conCambio(c, itemId, cambio));
    escribirCola(local, this.cola());
    void this.enviar(itemId, cambio);
  }

  /** Sends one queued change; on success it leaves the queue (unless a newer one replaced it) */
  private async enviar(itemId: number, cambio: RespuestaBorrador | null): Promise<boolean> {
    const clave = this.clave();
    const local = this.claveLocal();
    if (!clave || !local) return false;
    try {
      if (cambio) await this.checklist.guardarRespuesta(clave, itemId, cambio);
      else await this.checklist.quitarRespuesta(clave, itemId);
    } catch {
      this.programarReintento();
      return false;
    }
    if (this.claveLocal() !== local) return true;
    this.servidor.update((s) => {
      const nuevo = { ...s };
      if (cambio) nuevo[itemId] = cambio;
      else delete nuevo[itemId];
      return nuevo;
    });
    this.cola.update((c) => quitarDeCola(c, itemId, cambio));
    escribirCola(local, this.cola());
    return true;
  }

  private programarReintento(): void {
    if (this.reintento) return;
    this.reintento = setTimeout(() => {
      this.reintento = null;
      void this.reintentar();
    }, REINTENTO_MS);
  }

  /** Re-sends everything queued; true when nothing is left */
  private async reintentar(): Promise<boolean> {
    const pendientes = Object.entries(this.cola());
    for (const [id, cambio] of pendientes) await this.enviar(Number(id), cambio);
    return Object.keys(this.cola()).length === 0;
  }

  /** Saves the open/close ticket (as the form's "Abrir lab" / "Cerrar lab") and confirms the draft */
  protected async guardar(): Promise<void> {
    const l = this.lab();
    const clave = this.clave();
    const local = this.claveLocal();
    if (!l || !clave || !local || !this.listo() || this.guardando()) return;
    const nombre = this.tipo() === 'apertura' ? 'Apertura' : 'Cierre';
    this.guardando.set(true);
    try {
      if (!(await this.reintentar())) {
        this.notificaciones.aviso('Hay puntos sin guardar. Revisa la conexión y vuelve a intentar.');
        return;
      }
      let ticket = this.ticketsCreados.get(local);
      if (ticket === undefined) {
        const [creado] = await this.operacion.crearAtenciones([{
          ambiente_id: l.id,
          pc_id: null,
          lote: null,
          tipo: this.tipo() === 'apertura' ? 'apertura_lab' : 'cierre_lab',
          alcance: 'individual',
          descripcion: `${nombre} de ${l.codigo}`,
          solucion: null,
          detalles: {},
          prioridad: 2,
          docente_id: null,
          solicitante: null,
          colaboradores: [],
          estado: 'resuelto',
          resuelto_por: this.auth.perfil()?.id ?? null,
          resuelto_en: new Date().toISOString(),
          medio_solicitud: 'Presencial',
          urgente: false,
          turno: this.turno(),
          turno_trabajo_id: null,
        }]);
        ticket = creado.id;
        this.ticketsCreados.set(local, ticket);
      }
      try {
        await this.checklist.confirmar(clave, ticket);
      } catch (e) {
        this.notificaciones.error(e, 'El ticket se guardó, pero no el checklist. Toca Guardar otra vez');
        return;
      }
      this.ticketsCreados.delete(local);
      escribirCola(local, {});
      const n = this.cantidadProblemas();
      this.notificaciones.exito(`${nombre} de ${l.codigo} guardada.${n ? ` ${n === 1 ? '1 problema reportado' : `${n} problemas reportados`}.` : ''}`);
      this.guardado.emit();
    } catch (e) {
      this.notificaciones.error(e, 'No se guardó');
    } finally {
      this.guardando.set(false);
    }
  }
}
