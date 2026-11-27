import { Component, input, output } from '@angular/core';
import { FichaDirective } from '../../compartido/ficha.directive';
import { EstadoVacioComponent } from '../../compartido/estado-vacio.component';
import { EstadoChipComponent } from '../../compartido/estado-chip.component';
import { FechaPipe } from '../../compartido/fecha.pipe';
import { IconoComponent } from '../../compartido/icono.component';
import { AccionFila } from '../../compartido/acciones-fila';
import { AccionesFilaComponent } from '../../compartido/acciones-fila.component';
import { hhmm } from '../../core/fechas';
import { EstadoCierre, ReporteTurno, TurnoCodigo } from '../../core/modelos';
import { textoRetraso } from '../../core/operacion.service';
import { TURNOS_TICKET } from '../../core/tickets';
import { ResumenChecklistComponent } from './resumen-checklist.component';

const NOMBRE_TURNO = Object.fromEntries(TURNOS_TICKET.map((t) => [t.valor, t.texto])) as Record<TurnoCodigo, string>;

/** Labels of the close states (chip colours come from `ESTADOS_APP`) */
const ESTADOS: Record<EstadoCierre, { texto: string }> = {
  pendiente: { texto: 'Pendiente' },
  validado: { texto: 'Validado' },
  rechazado: { texto: 'Rechazado' },
};

/** A decision taken on one close */
export interface DecisionCierre {
  reporte: ReporteTurno;
  estado: Exclude<EstadoCierre, 'pendiente'>;
}

/**
 * Shift closes to validate (presentational), like Django's "cierres" tab: the
 * report with its turno, delay, author, novedades, PCs given de baja, task
 * count and key photo. Pending ones get Validar/Rechazar unless `esPropio`
 * says the viewer wrote it (the API refuses it too); decided ones show who
 * decided and when.
 */
@Component({
  selector: 'app-cierres-lista',
  imports: [EstadoVacioComponent, EstadoChipComponent, FechaPipe, IconoComponent, AccionesFilaComponent, ResumenChecklistComponent, FichaDirective],
  template: `
    @if (cierres().length) {
    <ul class="superficie-lista divide-y divide-borde" aria-label="Cierres de turno">
      @for (r of cierres(); track r.id) {
        <li class="fila flex gap-3 py-3 first:pt-4">
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-1.5">
              <app-estado-chip [estado]="r.estado ?? 'pendiente'" />
              <span class="chip bg-marca-50 text-marca-700">
                Turno {{ nombreTurno[r.turno].toLowerCase() }}@if (r.hora_inicio_turno && r.hora_fin_turno) { · {{ hhmm(r.hora_inicio_turno) }}–{{ hhmm(r.hora_fin_turno) }} }
              </span>
              @if (r.minutos_retraso) {
                <span class="chip bg-amber-100 text-amber-800">{{ textoRetraso(r.minutos_retraso) }} de retraso</span>
              }
              <span class="text-sm font-semibold">{{ r.creado_en | fecha: 'largaHora' }}</span>
              <span class="text-sm text-texto-3">· @if (r.autor?.nombre_completo && r.auxiliar_id) {<span appFicha="auxiliar" [fichaId]="r.auxiliar_id" [fichaNombre]="r.autor!.nombre_completo">{{ r.autor!.nombre_completo }}</span>} @else {{{ r.autor?.nombre_completo || '—' }}}</span>
            </div>
            @if (r.novedades) { <p class="mt-1.5 text-sm break-words whitespace-pre-line text-texto-2">{{ r.novedades }}</p> }
            <p class="mt-1 flex flex-wrap gap-x-3 text-xs text-texto-3">
              <span>{{ r.tareas?.length ?? 0 }} tarea(s) pendiente(s) dejadas</span>
              @if (r.pcs_baja?.length) {
                <span class="text-red-700">PCs dadas de baja: {{ etiquetasBaja(r) }}</span>
              }
              @if (!r.foto_path) { <span>Sin foto de llaves (o ya expiró)</span> }
            </p>
            <app-resumen-checklist [checklists]="r.checklists ?? []" [mostrarVacio]="true" />
            @if (r.estado && r.estado !== 'pendiente') {
              <p class="mt-1 text-xs text-texto-3">
                {{ estados[r.estado].texto }} por {{ r.validador?.nombre_completo || '—' }} · {{ r.validado_en | fecha: 'fechaHora' }}
              </p>
            } @else if (esPropio()(r)) {
              <p class="mt-1 text-xs text-texto-3">Es tu cierre: lo valida otro encargado o el jefe.</p>
            } @else if (puedeDecidir()) {
              <app-acciones-fila class="mt-2 !justify-start" [acciones]="ocupado() === r.id ? accionesOcupado : acciones"
                                 [nombre]="'cierre de ' + (r.autor?.nombre_completo || 'turno')"
                                 (elegir)="decidir.emit({ reporte: r, estado: $event === 'validar' ? 'validado' : 'rechazado' })" />
            }
          </div>
          @if (r.foto_path) {
            @if (fotos().get(r.id); as url) {
              <button type="button" class="h-20 w-20 shrink-0 overflow-hidden rounded-md bg-superficie-3" (click)="verFoto.emit({ url, titulo: 'Llaves · ' + (r.autor?.nombre_completo || '') })" aria-label="Ver foto">
                <img [src]="url" alt="Foto del cierre" class="h-full w-full object-cover" loading="lazy">
              </button>
            } @else {
              <span class="flex h-20 w-20 shrink-0 items-center justify-center rounded-md bg-superficie-3 text-texto-3"><app-icono nombre="camara" [tamano]="22" /></span>
            }
          }
        </li>
      }
    </ul>
    } @else if (cargando()) {
      <p class="superficie-lista py-10 text-center text-sm text-texto-2">Cargando…</p>
    } @else {
      <app-estado-vacio class="tarjeta" icono="cierre" [titulo]="vacio()" />
    }
  `,
})
export class CierresListaComponent {
  readonly cierres = input.required<ReporteTurno[]>();
  readonly fotos = input.required<Map<number, string>>();
  readonly esPropio = input.required<(r: ReporteTurno) => boolean>();
  /** Id of the close whose decision is being saved */
  readonly ocupado = input<number | null>(null);
  readonly vacio = input('No hay cierres en este estado');
  readonly cargando = input(false);
  /** Validate/reject buttons (equipo editar) */
  readonly puedeDecidir = input(true);
  readonly decidir = output<DecisionCierre>();
  readonly verFoto = output<{ url: string; titulo: string }>();

  protected readonly estados = ESTADOS;
  protected readonly acciones: AccionFila[] = [
    { clave: 'validar', texto: 'Validar', icono: 'check' },
    { clave: 'rechazar', texto: 'Rechazar', icono: 'cerrar', peligro: true },
  ];
  /** While its decision is being saved */
  protected readonly accionesOcupado: AccionFila[] = this.acciones.map((a) => ({ ...a, deshabilitada: true }));
  protected readonly nombreTurno = NOMBRE_TURNO;
  protected readonly hhmm = hhmm;
  protected readonly textoRetraso = textoRetraso;

  protected etiquetasBaja(r: ReporteTurno): string {
    return (r.pcs_baja ?? []).map((p) => p.etiqueta).join(', ');
  }
}
