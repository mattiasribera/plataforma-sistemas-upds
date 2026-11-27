import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconoComponent } from '../../compartido/icono.component';
import { formatoFecha, fechaActual } from '../../core/fechas';
import { TIPOS_TICKET } from '../../core/tickets';
import { environment } from '../../../environments/environment';
import { ESTADOS_SALA, SalaAhora } from './salas-ahora';

/**
 * Detail of one lab of "Laboratorios ahora" (presentational): state and reasons, what runs
 * now, the PCs by state and the last record. Shown in the side panel (desktop) and in the
 * bottom sheet (phone); "Ver en Laboratorios" opens the lab on `/laboratorios?lab=<id>`.
 */
@Component({
  selector: 'app-detalle-sala',
  imports: [RouterLink, IconoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'grid content-start gap-4' },
  template: `
    @let s = sala();
    @let e = estados[s.semaforo];
    <div class="grid gap-1">
      <div class="flex items-center gap-2.5">
        <span class="font-mono text-[17px] font-semibold text-texto" [attr.id]="idTitulo()">{{ s.codigo }}</span>
        <span class="ml-auto inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[13px] font-semibold"
              [class]="(e.fondo || 'bg-ok-fondo') + ' ' + e.texto_tono">
          <span class="h-2 w-2 rounded-full" [class]="e.punto" aria-hidden="true"></span>{{ e.texto }}
        </span>
      </div>
      @if (s.nombre) { <p class="font-titulo text-[15px] font-semibold text-texto-2">{{ s.nombre }}</p> }
      @if (s.estado === 'mantenimiento') { <p class="text-[13px] text-atencion-texto">El laboratorio está en mantenimiento.</p> }
    </div>

    <div class="grid gap-0.5">
      <span class="text-[12.5px] font-medium text-texto-3">Ahora</span>
      @if (s.ahora; as a) {
        @if (a.ocupado) {
          <b class="font-titulo text-[15px] font-semibold text-texto">{{ a.titulo }}</b>
          <span class="text-[13.5px] text-texto-2">@if (a.detalle) {{{ a.detalle }} · }<span class="font-mono">{{ a.desde }}–{{ a.hasta }}</span></span>
        } @else {
          <b class="font-titulo text-[15px] font-semibold text-texto">Sin clase</b>
          <span class="text-[13.5px] text-texto-2">
            @if (a.libreHasta) { Libre hasta las <span class="font-mono">{{ a.libreHasta }}</span>@if (a.siguiente) { · después: {{ a.siguiente }}} }
            @else { Libre el resto del día }
          </span>
        }
      } @else {
        <span class="text-[13.5px] text-texto-3">No se pudo leer la ocupación de hoy.</span>
      }
    </div>

    <dl class="m-0 grid grid-cols-4 gap-1">
      @for (c of cifras(); track c.etiqueta) {
        <div class="rounded-[10px] bg-superficie px-1 pt-2 pb-1.5 text-center">
          <dt class="text-[11.5px] leading-tight font-medium text-texto-3">{{ c.etiqueta }}</dt>
          <dd class="m-0 mt-0.5 font-mono text-[17px] font-semibold text-texto">{{ c.valor }}</dd>
        </div>
      }
    </dl>

    <ul class="m-0 grid list-none gap-1.5 p-0 text-[13.5px] text-texto-2">
      @for (m of s.motivos; track m) {
        <li class="flex items-start gap-2"><app-icono nombre="alerta" [tamano]="16" class="mt-0.5 shrink-0" [class]="e.texto_tono" />{{ m }}</li>
      } @empty {
        <li class="flex items-start gap-2"><app-icono nombre="check" [tamano]="16" class="mt-0.5 shrink-0 text-ok-texto" />Sin novedades</li>
      }
    </ul>

    @if (ultima(); as u) { <p class="text-[12.5px] text-texto-3">Último registro: {{ u }}</p> }

    <a class="btn-secundario btn-sm w-fit pointer-coarse:min-h-11" routerLink="/laboratorios" [queryParams]="{ lab: s.id }" (click)="navegar.emit()">
      Ver en Laboratorios <app-icono nombre="siguiente" [tamano]="14" />
    </a>
  `,
})
export class DetalleSalaComponent {
  readonly sala = input.required<SalaAhora>();
  /** Id of the code element, so a dialog or region can use it as its label */
  readonly idTitulo = input<string | null>(null);
  /** The link was followed (the sheet closes) */
  readonly navegar = output<void>();

  protected readonly estados = ESTADOS_SALA;

  protected readonly cifras = computed(() => {
    const s = this.sala();
    return [
      { etiqueta: 'Operativas', valor: `${s.pcsOperativas}/${s.totalPcs}` },
      { etiqueta: 'Mant.', valor: s.pcsMantenimiento },
      { etiqueta: 'Inactivas', valor: s.pcsInactivas },
      { etiqueta: 'De baja', valor: s.pcsBaja },
    ];
  });

  /** "Apertura del laboratorio · Lucía Mamani · 07:40" (date only when not today) */
  protected readonly ultima = computed(() => {
    const u = this.sala().ultima;
    if (!u) return '';
    const hoy = formatoFecha(u.creado_en) === formatoFecha(fechaActual(environment.zonaHoraria));
    const cuando = formatoFecha(u.creado_en, hoy ? 'hora' : 'cortaHora');
    return [TIPOS_TICKET[u.tipo]?.texto ?? u.tipo, u.autor, cuando].filter(Boolean).join(' · ');
  });
}
