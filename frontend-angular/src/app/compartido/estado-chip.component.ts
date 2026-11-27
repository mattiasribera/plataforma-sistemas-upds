import { Component, computed, input } from '@angular/core';
import { IconoComponent } from './icono.component';

/**
 * Tones of a state chip: tinted background + text tone from the semantic status
 * tokens (`ok` / `atencion` / `critico`), every pair at least 4.5:1 in light and
 * dark mode (DESIGN.md §9.2). Solid fills with white text
 * (white on amber is 2.2:1) are not allowed.
 */
export type TonoEstado = 'exito' | 'progreso' | 'turno' | 'aviso' | 'error' | 'info' | 'neutro';

const CLASES_TONO: Record<TonoEstado, { chip: string; punto: string }> = {
  exito: { chip: 'bg-ok-fondo text-ok-texto', punto: 'bg-ok-punto' },
  progreso: { chip: 'bg-acento-suave text-acento-texto', punto: 'bg-acento' },
  // Categories, not states: they keep their own hue (DESIGN.md §2)
  turno: { chip: 'bg-orange-100 text-orange-800', punto: 'bg-orange-600' },
  aviso: { chip: 'bg-atencion-fondo text-atencion-texto', punto: 'bg-atencion-punto' },
  error: { chip: 'bg-critico-fondo text-critico-texto', punto: 'bg-critico-punto' },
  info: { chip: 'bg-sky-100 text-sky-800', punto: 'bg-sky-600' },
  neutro: { chip: 'bg-superficie-3 text-texto-2', punto: 'bg-texto-3' },
};

/**
 * Solid colour of each tone as a theme variable: the same hue as the chip dot
 * (`punto` above). Charts resolve it with `colorEstado()` (`compartido/graficos`)
 * so a state looks the same in a chip and in a chart.
 */
export const VARIABLE_TONO: Record<TonoEstado, string> = {
  exito: '--color-ok-punto',
  progreso: '--color-acento',
  turno: '--color-orange-600',
  aviso: '--color-atencion-punto',
  error: '--color-critico-punto',
  info: '--color-sky-600',
  neutro: '--color-texto-3',
};

/** Label, tone and optional 12px icon of one state */
export interface EstiloEstado {
  etiqueta: string;
  tono: TonoEstado;
  icono?: string;
}

/**
 * THE state map of the app: one key → one label and one colour on every screen.
 * Keys are the backend values; labels are the Spanish text users read.
 */
export const ESTADOS_APP: Record<string, EstiloEstado> = {
  // Attentions (Soporte and labs)
  pendiente: { etiqueta: 'Pendiente', tono: 'aviso' },
  en_proceso: { etiqueta: 'En proceso', tono: 'progreso' },
  en_curso: { etiqueta: 'En curso', tono: 'progreso' },
  resuelto: { etiqueta: 'Resuelto', tono: 'exito' },
  /** Registered outside the person's shift: same look in Soporte, labs and presence */
  fuera_de_turno: { etiqueta: 'Fuera de turno', tono: 'turno', icono: 'hora' },
  // Shift closes
  validado: { etiqueta: 'Validado', tono: 'exito' },
  rechazado: { etiqueta: 'Rechazado', tono: 'error' },
  // Lost objects
  en_custodia: { etiqueta: 'En custodia', tono: 'aviso' },
  entregado: { etiqueta: 'Entregado', tono: 'exito' },
  vencido: { etiqueta: 'Vencido', tono: 'error' },
  // Soporte presence
  disponible: { etiqueta: 'Disponible', tono: 'exito' },
  ocupado: { etiqueta: 'Ocupado', tono: 'aviso' },
  extraturno: { etiqueta: 'Fuera de turno', tono: 'turno', icono: 'hora' },
  ausente: { etiqueta: 'Ausente', tono: 'neutro' },
  // PCs and labs
  operativa: { etiqueta: 'Activa', tono: 'exito' },
  inactiva: { etiqueta: 'Inactiva', tono: 'neutro' },
  mantenimiento: { etiqueta: 'Mantenimiento', tono: 'aviso' },
  baja: { etiqueta: 'De baja', tono: 'error' },
  // Corrective repair result
  reparada: { etiqueta: 'Reparada', tono: 'exito' },
  sigue: { etiqueta: 'Sigue en mantenimiento', tono: 'aviso' },
  requiere_baja: { etiqueta: 'Dar de baja', tono: 'error' },
  // Records that are on or off (users, labs, failures)
  activo: { etiqueta: 'Activo', tono: 'exito' },
  inactivo: { etiqueta: 'Inactivo', tono: 'neutro' },
  // Suggestions
  revisada: { etiqueta: 'Revisada', tono: 'exito' },
  descartada: { etiqueta: 'Descartada', tono: 'neutro' },
  // Shifts and assignments in time
  vigente: { etiqueta: 'Vigente', tono: 'exito' },
  proximo: { etiqueta: 'Próximo', tono: 'aviso' },
  proxima: { etiqueta: 'Próxima', tono: 'aviso' },
  anterior: { etiqueta: 'Anterior', tono: 'neutro' },
};

/** Style of a state; unknown keys are neutral and show the key itself, never an empty chip */
export function estiloEstado(estado: string, mapa: Record<string, EstiloEstado> = {}): EstiloEstado {
  const conocido = mapa[estado] ?? ESTADOS_APP[estado];
  if (conocido) return conocido;
  const texto = estado.replace(/_/g, ' ');
  return { etiqueta: texto.charAt(0).toUpperCase() + texto.slice(1), tono: 'neutro' };
}

/**
 * State chip (presentational, DESIGN.md §9.2). The label carries the meaning;
 * the dot and the optional icon only repeat it.
 *
 * ```html
 * <app-estado-chip estado="fuera_de_turno" />
 * <app-estado-chip [estado]="t.estado" etiqueta="Resuelto · 3/3" />
 * ```
 */
@Component({
  selector: 'app-estado-chip',
  imports: [IconoComponent],
  host: { class: 'contents' },
  template: `
    <span class="chip whitespace-nowrap" [class]="clases().chip" [attr.title]="titulo() || null">
      @if (estilo().icono; as icono) {
        <app-icono [nombre]="icono" [tamano]="12" />
      } @else {
        <span class="h-1.5 w-1.5 shrink-0 rounded-full" [class]="clases().punto" aria-hidden="true"></span>
      }
      {{ etiqueta() || estilo().etiqueta }}<ng-content />
    </span>
  `,
})
export class EstadoChipComponent {
  /** State key (`pendiente`, `fuera_de_turno`, `en_custodia`…) */
  readonly estado = input.required<string>();
  /** Overrides or extends `ESTADOS_APP` for one screen */
  readonly mapa = input<Record<string, EstiloEstado>>({});
  /** Replaces the label text (e.g. adds a counter); the tone still comes from the state */
  readonly etiqueta = input('');
  /** Tooltip with extra detail */
  readonly titulo = input('');

  protected readonly estilo = computed(() => estiloEstado(this.estado(), this.mapa()));
  protected readonly clases = computed(() => CLASES_TONO[this.estilo().tono]);
}
