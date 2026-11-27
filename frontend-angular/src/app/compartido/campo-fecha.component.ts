import { A11yModule } from '@angular/cdk/a11y';
import { CdkConnectedOverlay, CdkOverlayOrigin, ConnectedPosition } from '@angular/cdk/overlay';
import { booleanAttribute, Component, computed, ElementRef, input, model, signal, viewChild } from '@angular/core';
import { environment } from '../../environments/environment';
import { aIso, deIso, diaIso, fechaActual, formatoFecha, MESES, sumarDias, sumarMeses } from '../core/fechas';
import { IconoComponent } from './icono.component';

/** Full weekday names, Monday first (es-BO) */
const DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
const DIAS_ABREV = ['lu', 'ma', 'mi', 'ju', 'vi', 'sá', 'do'];

/** Feriados as the date field takes them: a Set, or a Map fecha → descripción */
export type FeriadosFecha = ReadonlySet<string> | ReadonlyMap<string, string>;

/**
 * Why `fecha` (ISO) is a blocked day, or '' when it can be chosen: a feriado
 * (`Feriado: descripción`) or, with `sinDomingos`, a Sunday. Same rule as the
 * calendar of `app-campo-fecha`, for defaults and submit checks.
 */
export function motivoFechaBloqueada(fecha: string, feriados: FeriadosFecha, sinDomingos = true): string {
  if (feriados.has(fecha)) {
    const descripcion = feriados instanceof Map ? feriados.get(fecha) : '';
    return descripcion ? `Feriado: ${descripcion}` : 'Feriado';
  }
  return sinDomingos && diaIso(fecha) === 7 ? 'Domingo' : '';
}

/** Sentence for an inline error, e.g. "El 11/10/2026 es domingo", or '' when `fecha` is allowed */
export function textoFechaBloqueada(fecha: string, feriados: FeriadosFecha, sinDomingos = true): string {
  const motivo = fecha ? motivoFechaBloqueada(fecha, feriados, sinDomingos) : '';
  if (!motivo) return '';
  return `El ${formatoFecha(fecha)} ${motivo === 'Domingo' ? 'es domingo' : 'es feriado' + motivo.slice('Feriado'.length)}`;
}

/**
 * `fecha` itself when it is allowed; otherwise the closest allowed day in
 * `direccion` (-1: previous, for work already done; 1: next, for plans).
 */
export function diaPermitido(fecha: string, direccion: 1 | -1, feriados: FeriadosFecha, sinDomingos = true): string {
  let dia = fecha;
  // A year of consecutive blocked days cannot happen; the bound only guards the loop
  for (let i = 0; i < 366 && motivoFechaBloqueada(dia, feriados, sinDomingos); i++) dia = sumarDias(dia, direccion);
  return dia;
}

/** One day cell of the month grid */
interface Dia {
  fecha: string;
  numero: number;
  delMes: boolean;
  hoy: boolean;
  deshabilitado: boolean;
  motivo: string;
}

/**
 * Spanish date field (DESIGN.md §9.5). The trigger looks like `.campo` and shows
 * `dd/mm/aaaa`; the model stays ISO (`yyyy-mm-dd`, or `yyyy-mm` in `modo="mes"`).
 * The calendar opens in a CDK overlay with a focus trap: weeks start on Monday,
 * arrows move by day/week, PageUp/PageDown by month (Shift: by year),
 * Home/End to the week edges, Enter/Space choose, Esc closes and focus returns
 * to the trigger. Sundays and the given feriados can be blocked. Every target
 * is at least 44px. Presentational: the page passes the feriados
 * (`CatalogosService.conjuntoFeriados()`, endpoint `/feriados`).
 *
 * ```html
 * <label class="etiqueta" for="na-fec">Fecha</label>
 * <app-campo-fecha inputId="na-fec" [(valor)]="fecha" [max]="hoy" sinDomingos [feriados]="catalogos.conjuntoFeriados()" />
 * ```
 */
@Component({
  selector: 'app-campo-fecha',
  imports: [CdkOverlayOrigin, CdkConnectedOverlay, A11yModule, IconoComponent],
  host: { class: 'block' },
  template: `
    <button #disparador type="button" cdkOverlayOrigin #origen="cdkOverlayOrigin" [id]="inputId() || null"
            class="campo flex min-h-11 items-center justify-between gap-2 text-left"
            [class.text-texto-2]="!valor()" [disabled]="deshabilitado()"
            aria-haspopup="dialog" [attr.aria-expanded]="abierto()" [attr.aria-label]="etiquetaAccesible()"
            (click)="alternar()" (keydown.arrowDown)="abrir(); $event.preventDefault()">
      <span class="truncate">{{ texto() }}</span>
      <app-icono [nombre]="modo() === 'mes' ? 'rango' : 'calendario'" [tamano]="16" class="shrink-0 text-texto-2" />
    </button>

    <ng-template cdkConnectedOverlay [cdkConnectedOverlayOrigin]="origen" [cdkConnectedOverlayOpen]="abierto()"
                 [cdkConnectedOverlayPositions]="posiciones" [cdkConnectedOverlayHasBackdrop]="true"
                 cdkConnectedOverlayBackdropClass="cdk-overlay-transparent-backdrop" [cdkConnectedOverlayPush]="true"
                 (backdropClick)="cerrar()" (detach)="cerrar(false)" (overlayKeydown)="teclaPanel($event)">
      <div #panel role="dialog" aria-modal="true" [attr.aria-label]="modo() === 'mes' ? 'Elegir mes' : 'Elegir fecha'"
           class="tarjeta mt-1 w-[min(22.5rem,calc(100vw-1rem))] p-3 shadow-lg" animate.enter="entra-flotante" cdkTrapFocus [cdkTrapFocusAutoCapture]="true">
        <div class="mb-2 flex items-center justify-between gap-1">
          <button type="button" class="btn-fantasma min-h-11 min-w-11 !px-2" (click)="mover(modo() === 'mes' ? -12 : -1)"
                  [attr.aria-label]="modo() === 'mes' ? 'Año anterior' : 'Mes anterior'" [title]="modo() === 'mes' ? 'Año anterior' : 'Mes anterior'">
            <app-icono nombre="anterior" [tamano]="16" />
          </button>
          <p class="text-sm font-semibold text-texto" aria-live="polite">{{ tituloVista() }}</p>
          <button type="button" class="btn-fantasma min-h-11 min-w-11 !px-2" (click)="mover(modo() === 'mes' ? 12 : 1)"
                  [attr.aria-label]="modo() === 'mes' ? 'Año siguiente' : 'Mes siguiente'" [title]="modo() === 'mes' ? 'Año siguiente' : 'Mes siguiente'">
            <app-icono nombre="siguiente" [tamano]="16" />
          </button>
        </div>

        @if (modo() === 'dia') {
          <table role="grid" class="w-full table-fixed border-separate border-spacing-0.5 text-center" [attr.aria-label]="tituloVista()">
            <thead>
              <tr>
                @for (d of diasAbrev; track $index) {
                  <th scope="col" class="pb-1 text-xs font-semibold text-texto-2"><abbr [title]="dias[$index]" class="no-underline">{{ d }}</abbr></th>
                }
              </tr>
            </thead>
            <tbody>
              <!-- Tracked by position so the focused button survives a month change during fast key presses -->
              @for (semana of semanas(); track $index) {
                <tr>
                  @for (d of semana; track $index) {
                    <td role="gridcell" [attr.aria-selected]="d.fecha === valor()">
                      <button type="button" [attr.data-fecha]="d.fecha" [tabindex]="d.fecha === enfocada() ? 0 : -1"
                              class="h-11 w-full rounded-md text-sm tabular-nums transition" [class]="claseDia(d)"
                              [attr.aria-label]="etiquetaDia(d)" [attr.aria-disabled]="d.deshabilitado || null"
                              [attr.aria-current]="d.hoy ? 'date' : null" [title]="d.motivo"
                              (click)="elegir(d.fecha)" (keydown)="teclaDia($event)" (focus)="enfocada.set(d.fecha)">
                        {{ d.numero }}
                      </button>
                    </td>
                  }
                </tr>
              }
            </tbody>
          </table>
        } @else {
          <div role="grid" class="grid grid-cols-3 gap-1" [attr.aria-label]="tituloVista()">
            @for (m of meses(); track $index) {
              <button type="button" role="gridcell" [attr.data-fecha]="m.clave" [tabindex]="m.clave === enfocada() ? 0 : -1"
                      class="min-h-11 rounded-md text-sm transition" [class]="claseMes(m.clave, m.deshabilitado)"
                      [attr.aria-selected]="m.clave === valor()" [attr.aria-disabled]="m.deshabilitado || null"
                      (click)="elegir(m.clave)" (keydown)="teclaMes($event)" (focus)="enfocada.set(m.clave)">
                {{ m.nombre }}
              </button>
            }
          </div>
        }

        <div class="mt-2 flex items-center justify-between gap-2 border-t border-borde pt-2">
          <button type="button" class="btn-fantasma min-h-11" [disabled]="!hoyElegible()" (click)="elegir(hoyClave())">
            {{ modo() === 'mes' ? 'Este mes' : 'Hoy' }}
          </button>
          @if (permitirBorrar()) {
            <button type="button" class="btn-fantasma min-h-11" [disabled]="!valor()" (click)="borrar()">Borrar</button>
          }
        </div>
        @if (sinDomingos() || feriados().size) {
          <p class="mt-1 text-xs text-texto-2">{{ sinDomingos() ? 'Domingos y feriados bloqueados.' : 'Feriados bloqueados.' }}</p>
        }
      </div>
    </ng-template>
  `,
})
export class CampoFechaComponent {
  /** ISO date `yyyy-mm-dd` (`yyyy-mm` in month mode) or null; two-way `[(valor)]` */
  readonly valor = model<string | null>(null);
  /** `dia`: one date; `mes`: one month (replaces `<input type="month">`) */
  readonly modo = input<'dia' | 'mes'>('dia');
  /** id of the trigger, for `label[for]` */
  readonly inputId = input('');
  /** Accessible name when there is no visible label */
  readonly etiqueta = input('');
  readonly min = input<string | null>(null);
  readonly max = input<string | null>(null);
  /** Block Sundays (a bare `sinDomingos` attribute counts as true) */
  readonly sinDomingos = input(false, { transform: booleanAttribute });
  /** Blocked dates (feriados) with an optional reason; a Set or a Map fecha → descripción */
  readonly feriados = input<FeriadosFecha>(new Set<string>());
  readonly deshabilitado = input(false);
  readonly permitirBorrar = input(true);
  readonly placeholder = input('');

  protected readonly dias = DIAS;
  protected readonly diasAbrev = DIAS_ABREV;
  protected readonly posiciones: ConnectedPosition[] = [
    { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top' },
    { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom', offsetY: -8 },
  ];

  private readonly disparador = viewChild.required<ElementRef<HTMLButtonElement>>('disparador');
  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');
  protected readonly abierto = signal(false);
  /** Date (or month) holding the roving focus; it also decides the visible month/year */
  protected readonly enfocada = signal('');
  private readonly hoy = fechaActual(environment.zonaHoraria);

  protected readonly texto = computed(() => {
    const v = this.valor();
    if (!v) return this.placeholder() || (this.modo() === 'mes' ? 'mm/aaaa' : 'dd/mm/aaaa');
    if (this.modo() === 'mes') {
      const [a, m] = v.split('-').map(Number);
      return `${MESES[m - 1]} ${a}`;
    }
    return formatoFecha(v);
  });

  protected readonly etiquetaAccesible = computed(() => {
    const base = this.etiqueta();
    const elegido = this.valor() ? this.texto() : 'sin elegir';
    return base ? `${base}: ${elegido}` : null;
  });

  protected readonly hoyClave = computed(() => (this.modo() === 'mes' ? this.hoy.slice(0, 7) : this.hoy));
  protected readonly hoyElegible = computed(() =>
    this.modo() === 'mes' ? !this.mesFuera(this.hoyClave()) : !this.motivoBloqueo(this.hoy).bloqueado);

  protected readonly tituloVista = computed(() => {
    const f = this.enfocada() || this.hoy;
    const [a, m] = f.split('-').map(Number);
    return this.modo() === 'mes' ? String(a) : `${MESES[m - 1]} ${a}`;
  });

  /** Weeks (Monday first) of the focused month */
  protected readonly semanas = computed<Dia[][]>(() => {
    const foco = this.enfocada() || this.hoy;
    const primero = foco.slice(0, 8) + '01';
    const mes = foco.slice(0, 7);
    let fecha = sumarDias(primero, -(diaIso(primero) - 1));
    const semanas: Dia[][] = [];
    do {
      const semana: Dia[] = [];
      for (let i = 0; i < 7; i++) {
        const { bloqueado, motivo } = this.motivoBloqueo(fecha);
        semana.push({ fecha, numero: deIso(fecha).getDate(), delMes: fecha.startsWith(mes), hoy: fecha === this.hoy, deshabilitado: bloqueado, motivo });
        fecha = sumarDias(fecha, 1);
      }
      semanas.push(semana);
    } while (fecha.startsWith(mes));
    return semanas;
  });

  /** The 12 months of the focused year */
  protected readonly meses = computed(() => {
    const anio = (this.enfocada() || this.hoy).slice(0, 4);
    return MESES.map((nombre, i) => {
      const clave = `${anio}-${String(i + 1).padStart(2, '0')}`;
      return { clave, nombre, deshabilitado: this.mesFuera(clave) };
    });
  });

  protected alternar(): void {
    if (this.abierto()) this.cerrar();
    else this.abrir();
  }

  protected abrir(): void {
    if (this.deshabilitado()) return;
    this.enfocada.set(this.valor() || this.hoyClave());
    this.abierto.set(true);
    this.enfocarCelda();
  }

  protected cerrar(devolverFoco = true): void {
    if (!this.abierto()) return;
    this.abierto.set(false);
    if (devolverFoco) this.disparador().nativeElement.focus();
  }

  protected elegir(clave: string): void {
    const bloqueado = this.modo() === 'mes' ? this.mesFuera(clave) : this.motivoBloqueo(clave).bloqueado;
    if (bloqueado) return;
    this.valor.set(clave);
    this.cerrar();
  }

  protected borrar(): void {
    this.valor.set(null);
    this.cerrar();
  }

  /** Header arrows: months in day mode, years (±12) in month mode */
  protected mover(meses: number): void {
    const base = this.enfocada() || this.hoyClave();
    this.enfocada.set(this.modo() === 'mes' ? this.claveMes(base, meses) : sumarMeses(base, meses));
  }

  protected teclaPanel(evento: KeyboardEvent): void {
    if (evento.key === 'Escape') {
      evento.preventDefault();
      this.cerrar();
    }
  }

  protected teclaDia(evento: KeyboardEvent): void {
    const f = this.enfocada();
    const pasos: Record<string, () => string> = {
      ArrowLeft: () => sumarDias(f, -1),
      ArrowRight: () => sumarDias(f, 1),
      ArrowUp: () => sumarDias(f, -7),
      ArrowDown: () => sumarDias(f, 7),
      Home: () => sumarDias(f, -(diaIso(f) - 1)),
      End: () => sumarDias(f, 7 - diaIso(f)),
      PageUp: () => sumarMeses(f, evento.shiftKey ? -12 : -1),
      PageDown: () => sumarMeses(f, evento.shiftKey ? 12 : 1),
    };
    this.teclaComun(evento, pasos);
  }

  protected teclaMes(evento: KeyboardEvent): void {
    const f = this.enfocada();
    const pasos: Record<string, () => string> = {
      ArrowLeft: () => this.claveMes(f, -1),
      ArrowRight: () => this.claveMes(f, 1),
      ArrowUp: () => this.claveMes(f, -3),
      ArrowDown: () => this.claveMes(f, 3),
      Home: () => f.slice(0, 4) + '-01',
      End: () => f.slice(0, 4) + '-12',
      PageUp: () => this.claveMes(f, -12),
      PageDown: () => this.claveMes(f, 12),
    };
    this.teclaComun(evento, pasos);
  }

  /** Disabled dates can take focus (they say why) but cannot be chosen */
  private teclaComun(evento: KeyboardEvent, pasos: Record<string, () => string>): void {
    if (evento.key === 'Enter' || evento.key === ' ') {
      evento.preventDefault();
      this.elegir(this.enfocada());
      return;
    }
    const paso = pasos[evento.key];
    if (!paso) return;
    evento.preventDefault();
    this.enfocada.set(paso());
    this.enfocarCelda();
  }

  /** Moves DOM focus to the cell of `enfocada` once it is rendered */
  private enfocarCelda(): void {
    setTimeout(() => {
      this.panel()?.nativeElement.querySelector<HTMLButtonElement>(`button[data-fecha="${this.enfocada()}"]`)?.focus();
    });
  }

  private motivoBloqueo(fecha: string): { bloqueado: boolean; motivo: string } {
    const min = this.min();
    const max = this.max();
    if (min && fecha < min) return { bloqueado: true, motivo: 'Antes de la fecha mínima' };
    if (max && fecha > max) return { bloqueado: true, motivo: 'Después de la fecha máxima' };
    const motivo = motivoFechaBloqueada(fecha, this.feriados(), this.sinDomingos());
    return { bloqueado: !!motivo, motivo };
  }

  private mesFuera(clave: string): boolean {
    const min = this.min()?.slice(0, 7);
    const max = this.max()?.slice(0, 7);
    return (!!min && clave < min) || (!!max && clave > max);
  }

  private claveMes(clave: string, delta: number): string {
    const [a, m] = clave.split('-').map(Number);
    return aIso(new Date(a, m - 1 + delta, 1)).slice(0, 7);
  }

  protected etiquetaDia(d: Dia): string {
    const [a, m, n] = d.fecha.split('-').map(Number);
    const texto = `${DIAS[diaIso(d.fecha) - 1]} ${n} de ${MESES[m - 1].toLowerCase()} de ${a}`;
    return d.motivo ? `${texto}, no disponible (${d.motivo.toLowerCase()})` : texto;
  }

  protected claseDia(d: Dia): string {
    if (d.fecha === this.valor()) return 'bg-acento font-semibold text-white hover:bg-acento-hover';
    if (d.deshabilitado) return 'cursor-not-allowed text-texto-2 line-through opacity-60';
    const base = d.delMes ? 'text-texto hover:bg-acento-suave' : 'text-texto-2 hover:bg-superficie-3';
    return d.hoy ? `${base} font-semibold ring-1 ring-acento ring-inset` : base;
  }

  protected claseMes(clave: string, deshabilitado: boolean): string {
    if (clave === this.valor()) return 'bg-acento font-semibold text-white hover:bg-acento-hover';
    if (deshabilitado) return 'cursor-not-allowed text-texto-2 line-through opacity-60';
    return clave === this.hoyClave() ? 'font-semibold text-texto ring-1 ring-acento ring-inset hover:bg-acento-suave' : 'text-texto hover:bg-acento-suave';
  }
}
