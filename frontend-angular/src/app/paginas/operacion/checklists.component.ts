import { Component, effect, inject, signal, untracked } from '@angular/core';
import { CampoFechaComponent } from '../../compartido/campo-fecha.component';
import { EstadoVacioComponent } from '../../compartido/estado-vacio.component';
import { FechaPipe } from '../../compartido/fecha.pipe';
import { IconoComponent } from '../../compartido/icono.component';
import { ModalComponent } from '../../compartido/modal.component';
import { PageHeaderComponent } from '../../compartido/page-header.component';
import { ChecklistService, conteoRespuestas, LabChecklist } from '../../core/checklist.service';
import { hoyIso } from '../../core/fechas';
import { ResumenChecklist, TurnoCodigo } from '../../core/modelos';
import { NotificacionesService } from '../../core/notificaciones.service';
import { TURNOS_TICKET } from '../../core/tickets';

/**
 * Lab checklist history (container, `/checklists`): supervisors pick a La Paz day and a turno
 * and see the confirmed open/close checklists of every lab; "Ver" opens one with all its answers.
 */
@Component({
  selector: 'app-checklists',
  imports: [PageHeaderComponent, CampoFechaComponent, EstadoVacioComponent, FechaPipe, IconoComponent, ModalComponent],
  template: `
    <app-page-header titulo="Checklists de laboratorio" descripcion="Apertura y cierre de los laboratorios por día y turno" />

    <div class="mb-4 flex flex-wrap items-end gap-3" role="search" aria-label="Elegir día y turno">
      <div>
        <label class="etiqueta" for="checklists-fecha">Día</label>
        <app-campo-fecha inputId="checklists-fecha" [valor]="fecha()" (valorChange)="fecha.set($event ?? hoy)" [max]="hoy" [permitirBorrar]="false" />
      </div>
      <div class="flex rounded-lg bg-superficie-3 p-0.5" role="group" aria-label="Turno">
        @for (t of turnos; track t.valor) {
          <button type="button" class="toque flex-1 rounded-md px-3 py-1 text-sm font-medium transition" [attr.aria-pressed]="turno() === t.valor"
                  [class]="turno() === t.valor ? 'bg-superficie text-acento-texto shadow-sombra-1' : 'text-texto-2'"
                  (click)="turno.set(t.valor)">{{ t.texto }}</button>
        }
      </div>
    </div>

    @if (error()) {
      <div class="tarjeta mb-4 border-critico-punto bg-critico-fondo p-4 text-sm text-critico-texto" role="alert">
        No se pudieron cargar los checklists: {{ error() }}
        <button class="btn-secundario btn-sm ml-2" (click)="cargar()">Reintentar</button>
      </div>
    }

    @if (items().length) {
      <div class="superficie-lista">
        <table class="tabla tabla-lista tabla-apilada">
          <thead>
            <tr><th scope="col">Laboratorio</th><th scope="col">Tipo</th><th scope="col">Resultado</th><th scope="col">Autor</th>
              <th scope="col"><span class="sr-only">Acciones</span></th></tr>
          </thead>
          <tbody>
            @for (c of items(); track c.id) {
              <tr>
                <td><span class="font-semibold text-texto">{{ c.codigo ?? '—' }}</span></td>
                <td data-etiqueta="Tipo">{{ c.tipo === 'apertura' ? 'Apertura' : 'Cierre' }}</td>
                <td data-etiqueta="Resultado">
                  <span class="tabular-nums">{{ c.ok }} bien</span>
                  @if (c.problemas.length) {
                    <span class="font-medium text-critico-texto"> · {{ c.problemas.length }} con problema</span>
                  } @else {
                    <span class="text-ok-texto"> · todo bien</span>
                  }
                </td>
                <td data-etiqueta="Autor">{{ c.autor ?? '—' }}</td>
                <td class="celda-acciones">
                  <button type="button" class="btn-secundario btn-sm" [attr.aria-label]="'Ver checklist de ' + (c.codigo ?? 'laboratorio')" (click)="abrir(c)">
                    <app-icono nombre="ver" [tamano]="16" /> Ver
                  </button>
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    } @else if (!cargando() && !error()) {
      <app-estado-vacio class="tarjeta" icono="cierre" titulo="Sin checklists en este turno"
                        descripcion="Nadie confirmó un checklist de apertura o cierre ese día en ese turno." />
    }

    <app-modal [abierto]="!!detalle() || abriendo()" [titulo]="tituloDetalle()" ancho="lg" (cerrar)="cerrarDetalle()">
      @if (detalle(); as d) {
        @let n = conteo(d.respuestas);
        <p class="mb-3 text-sm text-texto-2">
          {{ d.fecha | fecha }} · turno {{ nombreTurno(d.turno) }}@if (d.autor) { · {{ d.autor }} } · {{ n.ok }} bien, {{ n.problemas }} con problema
        </p>
        <ol class="space-y-2">
          @for (r of d.respuestas; track r.id) {
            <li class="tarjeta flex gap-3 p-3">
              <app-icono [nombre]="r.ok ? 'ok' : 'alerta'" [tamano]="18" class="mt-0.5 shrink-0" [class]="r.ok ? 'text-ok-texto' : 'text-critico-texto'" />
              <div class="min-w-0 flex-1">
                <p class="text-sm font-semibold text-texto">{{ r.texto }}</p>
                @if (r.nota) { <p class="mt-0.5 text-sm text-texto-2">{{ r.nota }}</p> }
                @if (r.atencion_id) { <p class="mt-0.5 text-xs text-texto-3">Atención #{{ r.atencion_id }}</p> }
              </div>
            </li>
          } @empty {
            <app-estado-vacio titulo="Sin respuestas" />
          }
        </ol>
      } @else {
        <p class="p-6 text-center text-sm text-texto-3">Cargando…</p>
      }
      <ng-container pie><button class="btn-secundario" (click)="cerrarDetalle()">Cerrar</button></ng-container>
    </app-modal>
  `,
})
export class ChecklistsComponent {
  private readonly servicio = inject(ChecklistService);
  private readonly notificaciones = inject(NotificacionesService);

  protected readonly hoy = hoyIso();
  protected readonly turnos = TURNOS_TICKET;
  protected readonly conteo = conteoRespuestas;

  protected readonly fecha = signal<string>(this.hoy);
  protected readonly turno = signal<TurnoCodigo>('M');
  protected readonly items = signal<ResumenChecklist[]>([]);
  protected readonly cargando = signal(false);
  protected readonly error = signal('');
  protected readonly detalle = signal<LabChecklist | null>(null);
  protected readonly abriendo = signal(false);
  private pedido = 0;

  constructor() {
    effect(() => {
      this.fecha();
      this.turno();
      untracked(() => void this.cargar());
    });
  }

  protected async cargar(): Promise<void> {
    const pedido = ++this.pedido;
    this.cargando.set(true);
    try {
      const lista = await this.servicio.resumenTurno(this.turno(), this.fecha());
      if (pedido !== this.pedido) return;
      this.items.set(lista);
      this.error.set('');
    } catch (e) {
      if (pedido !== this.pedido) return;
      this.items.set([]);
      this.error.set(e instanceof Error ? e.message : String(e));
    } finally {
      if (pedido === this.pedido) this.cargando.set(false);
    }
  }

  protected async abrir(c: ResumenChecklist): Promise<void> {
    this.detalle.set(null);
    this.abriendo.set(true);
    try {
      this.detalle.set(await this.servicio.ver(c.id));
    } catch (e) {
      this.notificaciones.error(e, 'No se abrió el checklist');
    } finally {
      this.abriendo.set(false);
    }
  }

  protected cerrarDetalle(): void {
    this.detalle.set(null);
    this.abriendo.set(false);
  }

  protected tituloDetalle(): string {
    const d = this.detalle();
    if (!d) return 'Checklist';
    return `${d.tipo === 'apertura' ? 'Apertura' : 'Cierre'} · ${d.ambiente_codigo ?? 'Laboratorio'}`;
  }

  protected nombreTurno(codigo: string): string {
    return this.turnos.find((t) => t.valor === codigo)?.texto ?? codigo;
  }
}
