import { A11yModule } from '@angular/cdk/a11y';
import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, DestroyRef, HostListener, inject, input, output, signal } from '@angular/core';
import { EstadoVacioComponent } from '../../compartido/estado-vacio.component';
import { IconoComponent } from '../../compartido/icono.component';
import { Ambiente, Software, TipoSoftware } from '../../core/modelos';
import { agruparPorCategoria, CLASE_LICENCIA, filtrarSoftware, textoLicencia } from './software-filtros';

/** One lab x software checkbox */
export interface CeldaSoftware {
  ambienteId: number;
  softwareId: number;
}

/** Phone layout: under Tailwind's `md` */
const CONSULTA_MOVIL = '(max-width: 767.98px)';

/**
 * "Por laboratorio" tab of Software (presentational, proposal B): one lab at a time. Desktop:
 * the labs on the left, the chosen lab's software on the right grouped by categoria, with
 * checkboxes. Phone: a big sticky card with the lab (◀ ▶ to move, "Cambiar" opens a sheet with
 * every lab) and the categorias as collapsible groups. `instalado` is the container's draft
 * (lab id -> software ids) and `guardado` the saved state, so changed boxes show in amber.
 */
@Component({
  selector: 'app-software-por-lab',
  imports: [A11yModule, NgTemplateOutlet, EstadoVacioComponent, IconoComponent],
  host: { class: 'block' },
  template: `
    @if (!laboratorios().length) {
      <app-estado-vacio class="tarjeta" icono="laboratorio" titulo="No hay laboratorios" descripcion="Cuando el jefe registre laboratorios, aparecerán aquí." />
    } @else if (lab(); as l) {
      <div class="grid items-start gap-4 md:grid-cols-[220px_minmax(0,1fr)]">
        @if (movil()) {
          <!-- Phone: the chosen lab, always visible while scrolling the categorias -->
          <div class="sticky top-0 z-20 -mx-4 bg-fondo px-4 pt-2 pb-1">
            <div class="grid grid-cols-[44px_minmax(0,1fr)_44px] gap-1.5">
              <button type="button" class="btn-secundario min-h-14 justify-center px-0" [disabled]="indice() === 0" (click)="mover(-1)" aria-label="Laboratorio anterior">
                <app-icono nombre="anterior" [tamano]="18" />
              </button>
              <button type="button" class="tarjeta grid min-h-14 grid-cols-[6px_minmax(0,1fr)_auto] items-center gap-2.5 py-2 pr-3 pl-2 text-left"
                      (click)="abrirHoja($event)" aria-haspopup="dialog" [attr.aria-label]="'Laboratorio ' + l.codigo + ', ' + conteo(l.id) + ' programas. Cambiar de laboratorio'">
                <span class="w-1.5 self-stretch rounded-full" [style.background]="l.color"></span>
                <span class="min-w-0">
                  <span class="block font-mono text-[17px] leading-tight font-semibold text-texto">{{ l.codigo }}</span>
                  @if (conteo(l.id)) {
                    <span class="block text-[12px] text-texto-3"><span class="font-mono">{{ conteo(l.id) }}</span> programas@if (cambiados().has(l.id)) { · <span class="font-semibold text-atencion-texto">sin guardar</span> }</span>
                  } @else {
                    <span class="block text-[12px] font-semibold text-atencion-texto">Sin programas</span>
                  }
                </span>
                <span class="flex items-center gap-0.5 text-[12px] font-semibold whitespace-nowrap text-acento-texto">Cambiar <app-icono nombre="abajo" [tamano]="14" /></span>
              </button>
              <button type="button" class="btn-secundario min-h-14 justify-center px-0" [disabled]="indice() === laboratorios().length - 1" (click)="mover(1)" aria-label="Laboratorio siguiente">
                <app-icono nombre="siguiente" [tamano]="18" />
              </button>
            </div>
            <p class="mt-1 text-center text-[11.5px] text-texto-3">Laboratorio <span class="font-mono">{{ indice() + 1 }}</span> de <span class="font-mono">{{ laboratorios().length }}</span></p>
          </div>
        } @else {
          <nav class="tarjeta sticky top-0 grid max-h-[calc(100dvh-8rem)] gap-0.5 overflow-y-auto p-1.5" aria-label="Laboratorios">
            @for (x of laboratorios(); track x.id) {
              <button type="button" class="grid grid-cols-[4px_minmax(0,1fr)_auto] items-center gap-2.5 rounded-control px-2.5 py-2 text-left transition hover:bg-superficie-2"
                      [class]="x.id === l.id ? 'bg-acento-suave hover:bg-acento-suave' : ''" [attr.aria-current]="x.id === l.id ? 'true' : null" (click)="elegir.emit(x.id)">
                <span class="h-7 w-1 rounded-full" [style.background]="x.color"></span>
                <span class="min-w-0">
                  <span class="block font-mono text-[13.5px] font-semibold" [class]="x.id === l.id ? 'text-acento-texto' : 'text-texto'">{{ x.codigo }}</span>
                  <span class="block text-[12px] text-texto-3"><span class="font-mono">{{ conteo(x.id) }}</span> programas</span>
                </span>
                @if (cambiados().has(x.id)) { <span class="chip bg-atencion-fondo text-atencion-texto">sin guardar</span> }
                @else if (!conteo(x.id)) { <span class="chip bg-atencion-fondo text-atencion-texto">vacío</span> }
              </button>
            }
          </nav>
        }

        <div class="grid min-w-0 gap-3">
          @if (!movil()) {
            <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span class="h-3 w-3 rounded-[4px]" [style.background]="l.color" aria-hidden="true"></span>
              <h2 class="font-mono text-[20px] font-semibold text-texto">{{ l.codigo }}</h2>
              @if (l.nombre) { <span class="text-sm text-texto-2">{{ l.nombre }}</span> }
              <span class="text-sm text-texto-3"><span class="font-mono">{{ conteo(l.id) }}</span> programas instalados</span>
              @if (faltanEsenciales()) { <span class="chip bg-critico-fondo text-critico-texto"><app-icono nombre="alerta" [tamano]="12" /> Faltan {{ faltanEsenciales() }} esenciales</span> }
              <span class="flex-1"></span>
              <ng-container [ngTemplateOutlet]="copiar" />
            </div>
          } @else if (faltanEsenciales()) {
            <p class="chip justify-self-start bg-critico-fondo text-critico-texto"><app-icono nombre="alerta" [tamano]="12" /> Faltan {{ faltanEsenciales() }} esenciales</p>
          }

          @if (!conteo(l.id)) {
            <p class="flex items-start gap-2 rounded-control bg-atencion-fondo px-3 py-2.5 text-sm text-atencion-texto">
              <app-icono nombre="alerta" [tamano]="16" class="mt-0.5 shrink-0" />
              <span>Este laboratorio no tiene ningún programa.@if (puedeEditar()) { Usa «Copiar de otro lab» para empezar desde uno parecido, o márcalos abajo. }</span>
            </p>
          }

          <div class="flex flex-wrap items-center gap-2">
            <label class="relative min-w-0 flex-1 basis-56">
              <span class="sr-only">Buscar programa en {{ l.codigo }}</span>
              <app-icono nombre="buscar" [tamano]="16" class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-texto-3" />
              <input type="search" class="campo w-full pl-9" [placeholder]="'Buscar en ' + l.codigo" [value]="busqueda()" (input)="busqueda.set($any($event.target).value)">
            </label>
            <div class="flex h-10 rounded-control bg-superficie-3 p-0.5" role="group" aria-label="Tipo de software">
              @for (t of TIPOS; track t.valor) {
                <button type="button" class="rounded-[8px] px-3 text-[13px] font-medium transition" [attr.aria-pressed]="tipo() === t.valor"
                        [class]="tipo() === t.valor ? 'bg-superficie text-acento-texto shadow-sombra-1' : 'text-texto-2'" (click)="tipo.set(t.valor)">{{ t.texto }}</button>
              }
            </div>
            <label class="flex min-h-10 items-center gap-2 text-sm text-texto-2">
              <input type="checkbox" class="h-4 w-4 accent-acento" [checked]="soloInstalados()" (change)="soloInstalados.set(!soloInstalados())"> Solo instalados
            </label>
            @if (movil()) { <ng-container [ngTemplateOutlet]="copiar" /> }
          </div>

          @if (grupos().length) {
            <div class="grid items-start gap-3 lg:grid-cols-2">
              @for (g of grupos(); track g.categoria) {
                @if (movil()) {
                  <details class="tarjeta group" [open]="abiertos().has(g.categoria) || !!busqueda().trim()" (toggle)="alPlegar(g.categoria, $event)">
                    <summary class="flex min-h-12 cursor-pointer list-none items-center gap-2 px-3.5 [&::-webkit-details-marker]:hidden">
                      <span class="flex-1 font-titulo text-[14px] font-bold text-texto">{{ g.categoria }}</span>
                      <span class="font-mono text-[12.5px] text-texto-3">{{ instaladosEn(g.programas) }}/{{ g.programas.length }}</span>
                      <app-icono nombre="abajo" [tamano]="16" class="text-texto-3 transition-transform group-open:rotate-180" />
                    </summary>
                    <div class="grid gap-0.5 px-2 pb-2"><ng-container [ngTemplateOutlet]="casillas" [ngTemplateOutletContext]="{ $implicit: g.programas }" /></div>
                  </details>
                } @else {
                  <section class="tarjeta grid gap-0.5 p-3">
                    <h3 class="mb-1 flex items-baseline gap-2 px-1 font-titulo text-[14px] font-bold text-texto">
                      {{ g.categoria }} <span class="ml-auto font-mono text-[12px] font-medium text-texto-3">{{ instaladosEn(g.programas) }} de {{ g.programas.length }}</span>
                    </h3>
                    <ng-container [ngTemplateOutlet]="casillas" [ngTemplateOutletContext]="{ $implicit: g.programas }" />
                  </section>
                }
              }
            </div>
          } @else {
            <app-estado-vacio class="tarjeta" icono="software" [titulo]="software().length ? 'Ningún programa con estos filtros' : 'Sin programas en el catálogo'"
                              [descripcion]="software().length ? 'Prueba con otra búsqueda o quita «Solo instalados».' : 'Agrega programas en la pestaña Catálogo para marcarlos aquí.'" />
          }
        </div>
      </div>

      <!-- One checkbox per program of the chosen lab (amber = changed, not saved yet) -->
      <ng-template #casillas let-programas>
        @for (s of programas; track s.id) {
          <label class="flex min-h-10 items-center gap-2.5 rounded-[8px] px-2 py-1 text-sm transition"
                 [class]="cambio(s.id) ? 'bg-atencion-fondo' : puedeEditar() ? 'cursor-pointer hover:bg-superficie-2' : ''">
            <input type="checkbox" class="h-4 w-4 shrink-0 accent-acento" [checked]="tiene(s.id)" [disabled]="!puedeEditar()"
                   (change)="alternar.emit({ ambienteId: l.id, softwareId: s.id })">
            <span class="min-w-0 flex-1" [class.text-texto-3]="!s.activo">
              {{ s.nombre }}@if (s.version) { <span class="text-texto-3"> {{ s.version }}</span> }
              @if (s.esencial) { <span class="chip ml-1 bg-acento-suave text-acento-texto">esencial</span> }
              @if (!s.activo) { <span class="chip ml-1 bg-superficie-3 text-texto-3">inactivo</span> }
            </span>
            @if (s.licencia === 'sin_licencia' || s.licencia === 'por_verificar') {
              <span class="chip shrink-0" [class]="claseLicencia(s)">{{ textoLicencia(s.licencia) }}</span>
            }
          </label>
        }
      </ng-template>

      <ng-template #copiar>
        @if (puedeEditar() && origenes().length) {
          <label class="flex min-h-10 items-center gap-2 text-sm">
            <app-icono nombre="copiar" [tamano]="15" class="text-texto-3" />
            <span class="sr-only">Copiar los programas de otro laboratorio a {{ l.codigo }}</span>
            <select class="campo !w-auto !py-1.5" (change)="alCopiar($event)" [attr.aria-label]="'Copiar a ' + l.codigo + ' los programas de otro laboratorio'">
              <option value="">Copiar de otro lab…</option>
              @for (o of origenes(); track o.id) { <option [value]="o.id">{{ o.codigo }} ({{ conteo(o.id) }})</option> }
            </select>
          </label>
        }
      </ng-template>

      @if (hojaAbierta()) {
        <div class="fixed inset-0 z-40 bg-black/40" animate.enter="entra-fundido" animate.leave="sale-fundido" (click)="cerrarHoja()" aria-hidden="true"></div>
        <section animate.enter="entra-hoja" animate.leave="sale-hoja"
                 class="fixed inset-x-0 bottom-0 z-50 max-h-[85dvh] overflow-y-auto rounded-t-[26px] bg-superficie px-4 pt-2.5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-sombra-3"
                 role="dialog" aria-modal="true" aria-labelledby="hoja-labs-titulo" cdkTrapFocus [cdkTrapFocusAutoCapture]="true">
          <div class="mx-auto mb-2 h-[5px] w-10 rounded-full bg-borde-fuerte" aria-hidden="true"></div>
          <div class="mb-3 flex items-center gap-2">
            <h2 id="hoja-labs-titulo" class="flex-1 font-titulo text-[17px] font-bold text-texto">Elige un laboratorio</h2>
            <button type="button" class="btn-fantasma min-h-11 min-w-11 bg-superficie-3" (click)="cerrarHoja()" aria-label="Cerrar"><app-icono nombre="cerrar" [tamano]="18" /></button>
          </div>
          <div class="grid grid-cols-3 gap-2">
            @for (x of laboratorios(); track x.id) {
              <button type="button" class="grid min-h-16 justify-items-center gap-0.5 rounded-control border border-t-4 border-borde-fuerte px-1 py-2"
                      [class]="x.id === l.id ? 'bg-acento-suave ring-2 ring-acento' : 'bg-superficie'" [style.border-top-color]="x.color"
                      [attr.aria-current]="x.id === l.id ? 'true' : null" (click)="elegirDesdeHoja(x.id)">
                <span class="font-mono text-[13.5px] font-semibold text-texto">{{ x.codigo }}</span>
                @if (cambiados().has(x.id)) { <span class="text-[11px] font-semibold text-atencion-texto">sin guardar</span> }
                @else if (conteo(x.id)) { <span class="text-[11px] text-texto-3"><span class="font-mono">{{ conteo(x.id) }}</span> prog.</span> }
                @else { <span class="text-[11px] font-semibold text-atencion-texto">vacío</span> }
              </button>
            }
          </div>
        </section>
      }
    }
  `,
})
export class SoftwarePorLabComponent {
  /** Catalogue rows for this tab (the container already drops the inactive ones not installed anywhere) */
  readonly software = input.required<Software[]>();
  readonly laboratorios = input.required<Ambiente[]>();
  /** Draft: lab id -> software ids */
  readonly instalado = input.required<Map<number, Set<number>>>();
  /** Saved state, to mark the changed boxes */
  readonly guardado = input.required<Map<number, Set<number>>>();
  /** Chosen lab; null = the first one */
  readonly labId = input<number | null>(null);
  readonly cambiados = input<Set<number>>(new Set());
  readonly puedeEditar = input(false);
  readonly elegir = output<number>();
  readonly alternar = output<CeldaSoftware>();
  /** Replace the chosen lab's list with another lab's */
  readonly copiarDe = output<{ destino: number; origen: number }>();

  protected readonly TIPOS: readonly { valor: TipoSoftware | null; texto: string }[] = [
    { valor: null, texto: 'Todos' }, { valor: 'programa', texto: 'Programas' }, { valor: 'iso', texto: 'ISO' },
  ];
  protected readonly textoLicencia = textoLicencia;

  protected readonly busqueda = signal('');
  protected readonly tipo = signal<TipoSoftware | null>(null);
  protected readonly soloInstalados = signal(false);
  /** Phone: categorias the user opened */
  protected readonly abiertos = signal(new Set<string>());
  protected readonly hojaAbierta = signal(false);
  protected readonly movil = signal(typeof matchMedia === 'function' && matchMedia(CONSULTA_MOVIL).matches);
  private abridor: HTMLElement | null = null;

  protected readonly lab = computed(() => this.laboratorios().find((l) => l.id === this.labId()) ?? this.laboratorios()[0] ?? null);
  protected readonly indice = computed(() => Math.max(0, this.laboratorios().findIndex((l) => l.id === this.lab()?.id)));
  private readonly instaladoLab = computed(() => this.instalado().get(this.lab()?.id ?? -1) ?? new Set<number>());
  private readonly guardadoLab = computed(() => this.guardado().get(this.lab()?.id ?? -1) ?? new Set<number>());

  protected readonly grupos = computed(() => {
    const filtrados = filtrarSoftware(this.software(), { texto: this.busqueda(), tipo: this.tipo(), licencia: null });
    const set = this.instaladoLab();
    return agruparPorCategoria(this.soloInstalados() ? filtrados.filter((s) => set.has(s.id)) : filtrados);
  });

  /** Active esencial software missing in the chosen lab */
  protected readonly faltanEsenciales = computed(() => {
    const set = this.instaladoLab();
    return this.software().filter((s) => s.esencial && s.activo && !set.has(s.id)).length;
  });

  /** Labs whose list can be copied into the chosen one */
  protected readonly origenes = computed(() => this.laboratorios().filter((l) => l.id !== this.lab()?.id && this.conteo(l.id) > 0));

  constructor() {
    if (typeof matchMedia !== 'function') return;
    const consulta = matchMedia(CONSULTA_MOVIL);
    const alCambiar = (e: MediaQueryListEvent) => {
      this.movil.set(e.matches);
      if (!e.matches) this.hojaAbierta.set(false);
    };
    consulta.addEventListener('change', alCambiar);
    inject(DestroyRef).onDestroy(() => consulta.removeEventListener('change', alCambiar));
  }

  protected conteo(labId: number): number {
    return this.instalado().get(labId)?.size ?? 0;
  }

  protected tiene(softwareId: number): boolean {
    return this.instaladoLab().has(softwareId);
  }

  /** The box differs from what is saved */
  protected cambio(softwareId: number): boolean {
    return this.instaladoLab().has(softwareId) !== this.guardadoLab().has(softwareId);
  }

  protected claseLicencia(s: Software): string {
    return CLASE_LICENCIA[s.licencia];
  }

  protected instaladosEn(programas: Software[]): number {
    const set = this.instaladoLab();
    return programas.filter((s) => set.has(s.id)).length;
  }

  protected mover(paso: number): void {
    const destino = this.laboratorios()[this.indice() + paso];
    if (destino) this.elegir.emit(destino.id);
  }

  protected alPlegar(categoria: string, evento: Event): void {
    const abierto = (evento.target as HTMLDetailsElement).open;
    this.abiertos.update((s) => {
      const n = new Set(s);
      if (abierto) n.add(categoria);
      else n.delete(categoria);
      return n;
    });
  }

  protected alCopiar(evento: Event): void {
    const select = evento.target as HTMLSelectElement;
    const origen = Number(select.value);
    select.value = '';
    const destino = this.lab()?.id;
    if (origen && destino) this.copiarDe.emit({ destino, origen });
  }

  protected abrirHoja(evento: Event): void {
    this.abridor = evento.currentTarget as HTMLElement | null;
    this.hojaAbierta.set(true);
  }

  protected cerrarHoja(): void {
    if (!this.hojaAbierta()) return;
    this.hojaAbierta.set(false);
    this.abridor?.focus({ preventScroll: true });
  }

  protected elegirDesdeHoja(labId: number): void {
    this.elegir.emit(labId);
    this.cerrarHoja();
  }

  @HostListener('document:keydown.escape')
  protected alEscape(): void {
    this.cerrarHoja();
  }
}
