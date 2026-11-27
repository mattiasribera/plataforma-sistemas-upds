import { A11yModule } from '@angular/cdk/a11y';
import { SenalDirective } from '../../compartido/senal.directive';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, HostListener, inject, input, output, signal } from '@angular/core';
import { IconoComponent } from '../../compartido/icono.component';
import { Semaforo } from '../laboratorios/semaforo-laboratorio';
import { DetalleSalaComponent } from './detalle-sala.component';
import { ESTADOS_SALA, etiquetaSala, lineaAhora, SalaAhora } from './salas-ahora';

/** Desktop = the detail lives in the side panel; below it, a tap opens the bottom sheet */
const CONSULTA_ESCRITORIO = '(min-width: 1024px)';

/**
 * "Laboratorios ahora" (E2 protagonist of the Jefe home): one tile per lab with its semáforo,
 * what runs now ("Libre hasta las HH:MM" when free) and its operative PCs. Only labs that need
 * attention are tinted. Hover or focus picks the lab shown in the side panel (desktop); a tap
 * opens a bottom sheet (phone). Tiles are buttons; left/right arrows move between them. Grid layout
 * only: the real building layout is not known yet.
 */
@Component({
  selector: 'app-labs-ahora',
  imports: [SenalDirective, A11yModule, IconoComponent, DetalleSalaComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <section class="@container rounded-tarjeta bg-superficie p-4 shadow-sombra-1 sm:p-5" aria-labelledby="labs-ahora-titulo">
      <div class="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1">
        <div class="min-w-0">
          <h2 id="labs-ahora-titulo" class="font-titulo text-[19px] font-bold text-texto">Laboratorios ahora</h2>
          @if (salas(); as lista) {
            <p class="text-[13px] text-texto-3"><span class="font-mono">{{ enClase() }}</span> de <span class="font-mono">{{ lista.length }}</span> en clase ahora</p>
          }
        </div>
        <div class="ml-auto flex items-center gap-2 text-[13px] font-semibold whitespace-nowrap" [class]="error() ? 'text-atencion-texto' : 'text-texto-2'">
          <span class="vivo inline-flex items-center gap-[3px]" [class.vivo-pausa]="error()" aria-hidden="true"><i class="esfera"></i><i class="esfera esfera-verde"></i><i class="esfera esfera-azul"></i></span>
          {{ error() ? 'Sin conexión' : 'En vivo' }}
          @if (hace() !== null) { <span class="font-mono text-[12.5px] font-medium text-texto-3">{{ error() ? 'datos de ' : '' }}hace {{ textoHace() }}</span> }
        </div>
      </div>

      @if (salas(); as lista) {
        @if (lista.length) {
          <div class="grid gap-4 @min-[960px]:grid-cols-[minmax(0,1fr)_300px]">
            <div class="@container min-w-0">
              <div class="grid grid-cols-2 gap-2 @min-[480px]:grid-cols-3 @min-[620px]:grid-cols-4 @min-[700px]:grid-cols-5" role="group" aria-label="Laboratorios">
                @for (s of lista; track s.id; let i = $index) {
                  @let e = estados[s.semaforo];
                  <button type="button" class="flex min-h-[112px] min-w-0 flex-col gap-1.5 rounded-control border p-3 text-left transition-colors"
                          [appSenal]="s.semaforo" senalModo="empeora" [senalClase]="s.semaforo === 'rojo' ? 'destello-critico' : 'destello-atencion'"
                          [class]="claseSala(s)" [attr.aria-pressed]="seleccion()?.id === s.id" [attr.aria-label]="etiqueta(s)"
                          (mouseenter)="enfocar(s)" (focus)="enfocar(s)" (click)="tocar(s, $event)" (keydown)="mover($event, i)">
                    <span class="flex items-center gap-2">
                      <span class="font-mono text-[13.5px] font-semibold text-texto">{{ s.codigo }}</span>
                      <span class="ml-auto h-2 w-2 shrink-0 rounded-full" [class]="e.punto" aria-hidden="true"></span>
                    </span>
                    @if (s.semaforo !== 'verde') { <span class="-mt-1 truncate text-[12.5px] font-semibold" [class]="e.texto_tono">{{ e.texto }}</span> }
                    <span class="truncate text-[12.5px] leading-snug" [class]="s.ahora?.ocupado ? 'font-medium text-texto-2' : 'text-texto-3'">{{ linea(s) }}</span>
                    <span class="mt-auto flex items-baseline gap-1">
                      @if (s.totalPcs) {
                        <b class="font-mono text-xl leading-none font-semibold text-texto">{{ s.pcsOperativas }}</b>
                        <span class="font-mono text-[13px] text-texto-3">/{{ s.totalPcs }}</span>
                        <span class="truncate text-[11.5px] text-texto-3">operativas</span>
                      } @else {
                        <span class="text-[12px] text-texto-3">Sin PCs cargadas</span>
                      }
                    </span>
                  </button>
                }
              </div>
              <div class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-texto-2">
                @for (c of conteo(); track c.semaforo) {
                  <span class="inline-flex items-center gap-1.5"><span class="h-2 w-2 rounded-full" [class]="estados[c.semaforo].punto" aria-hidden="true"></span>{{ estados[c.semaforo].texto }} <b class="font-mono text-texto">{{ c.n }}</b></span>
                }
                <span class="text-texto-3 lg:ml-auto">{{ escritorio() ? 'Pasa el cursor o enfoca un laboratorio' : 'Toca un laboratorio para ver el detalle' }}</span>
              </div>
              <p class="mt-1 text-[12px] text-texto-3">PCs operativas sobre el total de cada laboratorio; el uso de cada PC en vivo todavía no se registra.</p>
            </div>

            @if (escritorio() && seleccion(); as s) {
              <aside class="rounded-[14px] bg-superficie-2 p-4" aria-live="polite" aria-labelledby="detalle-sala-panel">
                <app-detalle-sala [sala]="s" idTitulo="detalle-sala-panel" />
              </aside>
            }
          </div>
        } @else {
          <p class="text-sm text-texto-3">No hay laboratorios cargados.</p>
        }
      } @else if (cargando()) {
        <div class="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-5" role="status">
          @for (n of [1, 2, 3, 4, 5]; track n) { <div class="h-28 animate-pulse rounded-control bg-superficie-3"></div> }
          <span class="sr-only">Cargando…</span>
        </div>
      } @else {
        <div class="flex flex-wrap items-center gap-3 text-sm text-texto-2">
          No se pudo cargar el estado de los laboratorios.
          <button type="button" class="btn-secundario btn-sm" (click)="reintentar.emit()">Reintentar</button>
        </div>
      }
    </section>

    @if (hoja(); as s) {
      <div class="fixed inset-0 z-40 bg-black/40" animate.enter="entra-fundido" animate.leave="sale-fundido" (click)="cerrarHoja()" aria-hidden="true"></div>
      <section animate.enter="entra-hoja" animate.leave="sale-hoja" class="fixed inset-x-0 bottom-0 z-50 max-h-[85dvh] overflow-y-auto rounded-t-[26px] bg-superficie px-5 pt-2.5 pb-7 shadow-sombra-3"
               role="dialog" aria-modal="true" aria-labelledby="detalle-sala-hoja" cdkTrapFocus [cdkTrapFocusAutoCapture]="true">
        <div class="mx-auto mb-3 h-[5px] w-10 rounded-full bg-borde-fuerte" aria-hidden="true"></div>
        <div class="mb-1 flex justify-end">
          <button type="button" class="btn-fantasma min-h-11 min-w-11 bg-superficie-3" (click)="cerrarHoja()" aria-label="Cerrar">
            <app-icono nombre="cerrar" [tamano]="18" />
          </button>
        </div>
        <app-detalle-sala [sala]="s" idTitulo="detalle-sala-hoja" (navegar)="cerrarHoja(false)" />
      </section>
    }
  `,
})
export class LabsAhoraComponent {
  /** Tiles; null until the first read */
  readonly salas = input<SalaAhora[] | null>(null);
  readonly cargando = input(false);
  /** The last read failed (tiles, if any, are the last good ones) */
  readonly error = input(false);
  /** Seconds since the last good read */
  readonly hace = input<number | null>(null);
  readonly reintentar = output<void>();

  protected readonly estados = ESTADOS_SALA;
  protected readonly linea = (s: SalaAhora) => lineaAhora(s.ahora);
  protected readonly etiqueta = etiquetaSala;

  protected readonly escritorio = signal(typeof matchMedia === 'function' ? matchMedia(CONSULTA_ESCRITORIO).matches : true);
  private readonly elegida = signal<number | null>(null);
  /** Lab open in the phone sheet (its id, so a refresh keeps it current) */
  private readonly enHoja = signal<number | null>(null);
  private tocada: HTMLElement | null = null;

  /** Picked lab, or the first one that needs attention, or the first */
  protected readonly seleccion = computed(() => {
    const lista = this.salas() ?? [];
    const id = this.elegida();
    return lista.find((s) => s.id === id) ?? lista.find((s) => s.semaforo === 'rojo') ?? lista.find((s) => s.semaforo === 'amarillo') ?? lista[0] ?? null;
  });
  protected readonly hoja = computed(() => {
    const id = this.enHoja();
    return id === null ? null : ((this.salas() ?? []).find((s) => s.id === id) ?? null);
  });
  protected readonly enClase = computed(() => (this.salas() ?? []).filter((s) => s.ahora?.ocupado).length);
  protected readonly conteo = computed(() => {
    const lista = this.salas() ?? [];
    return (['rojo', 'amarillo', 'verde'] as Semaforo[]).map((semaforo) => ({ semaforo, n: lista.filter((s) => s.semaforo === semaforo).length }));
  });
  protected readonly textoHace = computed(() => {
    const s = this.hace() ?? 0;
    return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min`;
  });

  constructor() {
    if (typeof matchMedia !== 'function') return;
    const consulta = matchMedia(CONSULTA_ESCRITORIO);
    const alCambiar = (e: MediaQueryListEvent) => {
      this.escritorio.set(e.matches);
      if (e.matches) this.enHoja.set(null);
    };
    consulta.addEventListener('change', alCambiar);
    inject(DestroyRef).onDestroy(() => consulta.removeEventListener('change', alCambiar));
  }

  protected claseSala(s: SalaAhora): string {
    const fondo = ESTADOS_SALA[s.semaforo].fondo || 'bg-superficie-2';
    const marco = this.seleccion()?.id === s.id && this.escritorio() ? 'border-acento ring-1 ring-acento' : 'border-transparent hover:border-borde-fuerte';
    return `${fondo} ${marco}`;
  }

  protected enfocar(s: SalaAhora): void {
    if (this.escritorio()) this.elegida.set(s.id);
  }

  protected tocar(s: SalaAhora, evento: Event): void {
    this.elegida.set(s.id);
    if (this.escritorio()) return;
    this.tocada = evento.currentTarget as HTMLElement;
    this.enHoja.set(s.id);
  }

  /** Left/right arrows walk the tiles in reading order (up/down keep scrolling the page) */
  protected mover(evento: KeyboardEvent, i: number): void {
    const paso = ({ ArrowRight: 1, ArrowLeft: -1 } as Record<string, number>)[evento.key];
    if (!paso) return;
    const hermanos = (evento.currentTarget as HTMLElement).parentElement?.children;
    const destino = hermanos?.item(i + paso) as HTMLElement | null;
    if (!destino) return;
    evento.preventDefault();
    destino.focus();
  }

  protected cerrarHoja(devolverFoco = true): void {
    if (this.enHoja() === null) return;
    this.enHoja.set(null);
    if (devolverFoco) this.tocada?.focus();
    this.tocada = null;
  }

  @HostListener('document:keydown.escape')
  protected alEscape(): void {
    this.cerrarHoja();
  }
}
