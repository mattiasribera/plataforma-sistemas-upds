import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { duracion, EventoTurno, faseTurno, fraccionTurno, horasMinutos, minutoDe, minutoEnTurno, RangoTurno } from './reloj-turno';

const CX = 150;
const CY = 150;
const R = 118;

/**
 * Shift clock (presentational, E2 "Mi turno" protagonist): a 270° arc from the start to the end
 * of the turno, the elapsed part filled with the accent, a knob at "now", hour ticks and the
 * upcoming events of the turno as dots on the track (the next one larger). The centre says how
 * much is left (or when it starts / that it ended). Colours only through tokens.
 */
@Component({
  selector: 'app-reloj-turno',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <div class="relative mx-auto aspect-square w-full" [class]="compacto() ? '' : 'max-w-[268px] lg:max-w-[300px]'" role="img" [attr.aria-label]="etiqueta()">
      <svg viewBox="-12 -12 324 324" class="block h-full w-full overflow-visible" aria-hidden="true">
        <path [attr.d]="arco()" class="fill-none stroke-superficie-3" stroke-width="16" stroke-linecap="round" />
        @if (fraccion() > 0) {
          <path [attr.d]="arco()" pathLength="100" class="reloj-avance fill-none stroke-acento" stroke-width="16" stroke-linecap="round"
                [attr.stroke-dasharray]="fraccion() * 100 + ' 100'" />
        }
        @for (t of marcas(); track t.texto) {
          <line [attr.x1]="t.x1" [attr.y1]="t.y1" [attr.x2]="t.x2" [attr.y2]="t.y2" class="stroke-borde-fuerte" stroke-width="2" stroke-linecap="round" />
          @if (!compacto()) { <text [attr.x]="t.tx" [attr.y]="t.ty + 4" text-anchor="middle" class="fill-texto-3 font-mono text-[11.5px]">{{ t.texto }}</text> }
        }
        @for (e of puntos(); track e.clave) {
          <circle [attr.cx]="e.x" [attr.cy]="e.y" [attr.r]="e.proximo ? 6 : 4.5" class="fill-superficie"
                  [class]="e.proximo ? 'stroke-acento' : 'stroke-texto-3'" [attr.stroke-width]="e.proximo ? 3 : 2" />
        }
        @if (fase() === 'en_curso') { <circle [attr.cx]="perilla()[0]" [attr.cy]="perilla()[1]" r="13" class="reloj-halo fill-acento" /> }
        <circle [attr.cx]="perilla()[0]" [attr.cy]="perilla()[1]" r="9" class="fill-superficie stroke-acento" stroke-width="4" />
      </svg>

      @if (compacto()) {
        <!-- Phone (Mi turno, under 768px): only the time; the turno hours sit beside the clock -->
        <div class="absolute inset-0 grid place-content-center justify-items-center pb-1 text-center">
          @switch (fase()) {
            @case ('antes') {
              <span class="text-[11px] text-texto-2">Empieza en</span>
              <span class="font-mono text-[25px] leading-tight font-semibold tracking-tight text-texto">@if (faltan().h) { {{ faltan().h }}<small class="mr-1 font-texto text-[11px] font-medium text-texto-3">h</small> }{{ faltan().min }}<small class="font-texto text-[11px] font-medium text-texto-3">min</small></span>
            }
            @case ('en_curso') {
              <span class="text-[11px] text-texto-2">Quedan</span>
              <span class="font-mono text-[25px] leading-tight font-semibold tracking-tight text-texto">@if (quedan().h) { {{ quedan().h }}<small class="mr-1 font-texto text-[11px] font-medium text-texto-3">h</small> }{{ quedan().min }}<small class="font-texto text-[11px] font-medium text-texto-3">min</small></span>
              <span class="font-mono text-[11px] text-texto-2">{{ porcentaje() }}%</span>
            }
            @case ('despues') {
              <span class="text-[11px] text-texto-2">Terminó</span>
              <span class="font-mono text-[25px] leading-tight font-semibold tracking-tight text-texto">{{ rango().fin }}</span>
            }
          }
        </div>
      } @else {
      <div class="absolute inset-0 grid place-content-center justify-items-center gap-0.5 pb-1.5 text-center">
        @switch (fase()) {
          @case ('antes') {
            <span class="text-[13.5px] text-texto-2">Tu turno empieza en</span>
            <span class="my-1 font-mono text-[42px] leading-none font-semibold tracking-tight text-texto lg:text-[48px]">
              @if (faltan().h) { {{ faltan().h }}<small class="mr-1.5 ml-0.5 font-texto text-lg font-medium text-texto-3">h</small> }{{ faltan().min }}<small class="ml-0.5 font-texto text-lg font-medium text-texto-3">min</small>
            </span>
            <span class="text-[13.5px] text-texto-2">a las <span class="font-mono font-semibold text-texto">{{ rango().inicio }}</span></span>
          }
          @case ('en_curso') {
            <span class="text-[13.5px] text-texto-2">Quedan de tu turno</span>
            <span class="my-1 font-mono text-[42px] leading-none font-semibold tracking-tight text-texto lg:text-[48px]">
              @if (quedan().h) { {{ quedan().h }}<small class="mr-1.5 ml-0.5 font-texto text-lg font-medium text-texto-3">h</small> }{{ quedan().min }}<small class="ml-0.5 font-texto text-lg font-medium text-texto-3">min</small>
            </span>
            <span class="text-[13.5px] text-texto-2">Avance <span class="font-mono font-semibold text-texto">{{ porcentaje() }}%</span></span>
          }
          @case ('despues') {
            <span class="text-[13.5px] text-texto-2">Tu turno terminó a las</span>
            <span class="my-1 font-mono text-[42px] leading-none font-semibold tracking-tight text-texto lg:text-[48px]">{{ rango().fin }}</span>
            <span class="text-[13.5px] text-texto-2">Avance <span class="font-mono font-semibold text-texto">100%</span></span>
          }
        }
      </div>
      <div class="absolute inset-x-0 bottom-[6%] flex justify-between px-[14%] font-mono text-[12.5px] text-texto-3" aria-hidden="true">
        <span>{{ rango().inicio }}</span><span>{{ rango().fin }}</span>
      </div>
      }
    </div>
  `,
})
export class RelojTurnoComponent {
  readonly rango = input.required<RangoTurno>();
  /** Now, in minutes since midnight */
  readonly minuto = input.required<number>();
  readonly eventos = input<readonly EventoTurno[]>([]);
  readonly proximo = input<EventoTurno | null>(null);
  /** Phone size (~128px): no hour labels, only the time left in the centre; the parent sets the width */
  readonly compacto = input(false);

  /** Now on the turno's axis (after midnight, a turno crossing it counts the next day) */
  private readonly ahora = computed(() => minutoEnTurno(this.rango(), this.minuto()));
  protected readonly fase = computed(() => faseTurno(this.rango(), this.minuto()));
  protected readonly fraccion = computed(() => fraccionTurno(this.rango(), this.minuto()));
  protected readonly porcentaje = computed(() => Math.floor(this.fraccion() * 100));
  protected readonly quedan = computed(() => horasMinutos(minutoDe(this.rango().inicio) + duracion(this.rango()) - this.ahora()));
  protected readonly faltan = computed(() => horasMinutos(minutoDe(this.rango().inicio) - this.ahora()));

  protected readonly arco = computed(() => {
    const [x0, y0] = this.punto(0);
    const [x1, y1] = this.punto(1);
    return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${R} ${R} 0 1 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
  });

  protected readonly perilla = computed(() => this.punto(this.fraccion()).map((n) => +n.toFixed(1)));

  /** One tick per whole hour strictly inside the turno */
  protected readonly marcas = computed(() => {
    const ini = minutoDe(this.rango().inicio);
    const total = duracion(this.rango());
    const lista = [];
    for (let m = Math.floor(ini / 60) * 60 + 60; m < ini + total; m += 60) {
      const k = (m - ini) / total;
      const [x1, y1] = this.punto(k, R + 9);
      const [x2, y2] = this.punto(k, R + 14);
      const [tx, ty] = this.punto(k, R + 26);
      lista.push({ texto: String((m / 60) % 24).padStart(2, '0'), x1, y1, x2, y2, tx, ty });
    }
    return lista;
  });

  /** Upcoming events on the track */
  protected readonly puntos = computed(() => {
    const ini = minutoDe(this.rango().inicio);
    const total = duracion(this.rango());
    const proximo = this.proximo();
    return this.eventos()
      .filter((e) => !e.hecho && e.minuto > this.ahora() && e.minuto >= ini && e.minuto <= ini + total)
      .map((e) => {
        const [x, y] = this.punto((e.minuto - ini) / total);
        return { clave: `${e.minuto}|${e.texto}`, x, y, proximo: e === proximo };
      });
  });

  protected readonly etiqueta = computed(() => {
    const r = this.rango();
    const base = `Turno de ${r.inicio} a ${r.fin}.`;
    const p = this.proximo();
    const sig = p ? ` Lo próximo, a las ${p.hora}: ${p.texto}.` : '';
    switch (this.fase()) {
      case 'antes': return `${base} Empieza en ${this.faltan().h} horas y ${this.faltan().min} minutos.${sig}`;
      case 'despues': return `${base} El turno ya terminó.`;
      default: return `${base} Avance ${this.porcentaje()} por ciento; quedan ${this.quedan().h} horas y ${this.quedan().min} minutos.${sig}`;
    }
  });

  /** Point of the arc at fraction k (0 = start at 135°, 1 = end at 405°) */
  private punto(k: number, r = R): [number, number] {
    const a = ((135 + 270 * k) * Math.PI) / 180;
    return [+(CX + r * Math.cos(a)).toFixed(1), +(CY + r * Math.sin(a)).toFixed(1)];
  }
}
