import { Component, computed, DestroyRef, inject, input, OnInit, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { codigoBarrasNumero } from '../../compartido/codigo-barras';
import { FechaPipe } from '../../compartido/fecha.pipe';
import { IconoComponent } from '../../compartido/icono.component';
import { OpcionActivo } from '../../core/inventario.service';
import { AtencionSoporte } from '../../core/soporte.service';
import { detalleInsumos, textoActivo } from './activos-soporte';
import { ICONO_CATEGORIA, MEDIOS_ATENCION, opcionAtencion, SOLICITANTES_ATENCION } from './catalogo-atencion';
import { editableEnSoporte, etiquetaPendiente } from './pendientes-soporte';

/** Widest barcode each layout fits (stub label): 2 px bars on desktop, 1 px on the phone stub */
const ANCHO_CODIGO_ESCRITORIO = 184;
const ANCHO_CODIGO_CELULAR = 120;
/** How long the "scanned" bubble stays */
const GLOBO_MS = 3500;
/** Confetti pieces of a milestone ticket (#100, #200…) */
const PIEZAS_CONFETI = 40;
const COLORES_CONFETI = ['#223b87', '#e2b007', '#2e9b4f', '#2a62c9', '#e9c46a'];

/**
 * Ticket de una atención de Soporte (presentacional), dibujado como una entrada con talón: el
 * cuerpo en papel con el área, los datos y qué pasó / cómo se resolvió, y el talón azul con el
 * número del técnico y un código de barras de verdad (se escanea como ese número). Un sello dice
 * Resuelta o Pendiente. Editar y Eliminar solo aparecen cuando la página dice que es el dueño;
 * una pendiente no se edita: se cierra aquí mismo escribiendo la solución.
 */
@Component({
  imports: [FechaPipe, FormsModule, IconoComponent],
  selector: 'app-ticket-soporte',
  styleUrl: './ticket-papel.css',
  styles: `
    /* Barcode on a light label (scanners need dark bars on light, in both themes) */
    .codigo { position: relative; display: block; overflow: hidden; border-radius: 4px; background: #fffdf8; padding: 6px 0; line-height: 0; cursor: pointer; }
    .codigo svg { display: block; height: 40px; width: var(--ancho); }
    @media (min-width: 40rem) { .codigo svg { width: var(--ancho-escritorio); } }
    .codigo:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
    .laser { position: absolute; inset: 0 0 auto; height: 2px; background: #ff2d2d; box-shadow: 0 0 8px 2px rgb(255 45 45 / .7); opacity: 0; }
    .escaneando .laser { animation: laser .7s ease-in-out; }
    @keyframes laser { 0% { top: 0; opacity: 1 } 50% { top: calc(100% - 2px); opacity: 1 } 100% { top: 0; opacity: 0 } }

    /* Printed in, then the stamp lands */
    .imprime { animation: imprime .55s cubic-bezier(.2, .8, .2, 1) both; }
    .imprime .sello:not(.sello-mini) { animation: sella .35s .5s cubic-bezier(.3, 1.4, .5, 1) both; }
    @keyframes imprime { from { clip-path: inset(0 0 100% 0); transform: translateY(-14px) } to { clip-path: inset(0); transform: none } }
    @keyframes sella { 0% { opacity: 0; transform: rotate(-11deg) scale(1.9) } 70% { opacity: .9; transform: rotate(-11deg) scale(.94) } 100% { opacity: .82; transform: rotate(-11deg) scale(1) } }
    .confeti { position: absolute; top: -14px; width: 8px; height: 12px; border-radius: 2px; animation: cae 1.6s ease-in forwards; }
    @keyframes cae { to { transform: translateY(560px) rotate(540deg); opacity: .2 } }
    /* Reduced motion: the global rule (styles.css) already stops every animation; no confetti either */
    @media (prefers-reduced-motion: reduce) { .confeti { display: none; } }
  `,
  template: `
    @let a = atencion();
    <div class="relative">
      <div class="sombra imprime">
        <article class="ticket" [class.hito]="hito()" [attr.aria-labelledby]="'ticket-' + a.id">
          <div class="cuerpo flex min-w-0 flex-col gap-4 px-[18px] pt-5 pb-5 sm:gap-3 sm:px-[22px] sm:pb-[18px]">
            <p class="rotulo m-0 text-acento-texto">Soporte técnico<span class="hidden sm:inline"> · UPDS</span></p>
            <div class="flex items-center gap-3 pr-24 sm:pr-40">
              <span class="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-acento-suave text-acento-texto" aria-hidden="true">
                <app-icono [nombre]="iconoCategoria()" [tamano]="22" />
              </span>
              <div class="min-w-0">
                <h3 class="m-0 truncate font-titulo text-[19px] leading-tight font-black text-texto sm:text-[22px]" [id]="'ticket-' + a.id">
                  {{ area() }}<span class="sr-only">, ticket {{ numero() }}</span>
                </h3>
                <p class="m-0 truncate text-[12.5px] text-texto-3">{{ ruta() }}{{ ruta() ? ' · ' : '' }}{{ a.categoria }}</p>
              </div>
            </div>

            <dl class="linea-papel m-0 grid grid-cols-2 border-y sm:grid-cols-[.8fr_.65fr_1fr_1.25fr]">
              <div class="linea-papel py-2 pr-2.5"><dt class="rotulo text-texto-3">Fecha</dt><dd class="m-0 font-mono text-[13.5px] font-semibold">{{ a.fecha_registro | fecha }}</dd></div>
              <div class="linea-papel border-l py-2 pl-2.5 sm:pr-2.5"><dt class="rotulo text-texto-3">Hora</dt><dd class="m-0 font-mono text-[13.5px] font-semibold">{{ a.created_at | fecha: 'hora' }}</dd></div>
              <div class="linea-papel border-t py-2 pr-2.5 sm:border-t-0 sm:border-l sm:pl-2.5"><dt class="rotulo text-texto-3">Llegó por</dt>
                <dd class="m-0 flex items-center gap-1.5 truncate text-[13.5px] font-semibold"><app-icono [nombre]="medio().icono" [tamano]="14" />{{ medio().texto }}</dd></div>
              <div class="linea-papel border-t border-l py-2 pl-2.5 sm:border-t-0"><dt class="rotulo text-texto-3">Pidió</dt>
                <dd class="m-0 flex items-center gap-1.5 truncate text-[13.5px] font-semibold"><app-icono [nombre]="solicitante().icono" [tamano]="14" />{{ solicitante().texto }}</dd></div>
            </dl>

            <div class="grid gap-3.5 sm:grid-cols-2">
              <section>
                <h4 class="rotulo m-0 mb-1 text-texto-3">Qué pasó</h4>
                <p class="m-0 text-sm whitespace-pre-line text-texto">{{ a.descripcion }}</p>
              </section>
              <section>
                @if (a.estado === 'pendiente') {
                  @if (puedeResolver()) {
                    <form id="form-resolver" (ngSubmit)="enviarSolucion()">
                      <label class="rotulo mb-1 text-atencion-texto" for="sol-pendiente">Solución</label>
                      <textarea class="campo min-h-16 border-dashed" id="sol-pendiente" name="solucion" rows="3" maxlength="1000" placeholder="¿Qué hiciste para resolverla?"
                                [ngModel]="solucion()" (ngModelChange)="solucion.set($event)"></textarea>
                    </form>
                  } @else {
                    <h4 class="rotulo m-0 mb-1 text-atencion-texto">Solución</h4>
                    <p class="m-0 text-sm text-texto-2">Sin solución todavía.</p>
                  }
                } @else {
                  <h4 class="rotulo m-0 mb-1 text-ok-texto">Cómo se resolvió</h4>
                  <p class="m-0 text-sm whitespace-pre-line text-texto">{{ a.solucion }}</p>
                }
              </section>
            </div>

            @if (a.observaciones || a.enlace_apoyo || a.activo_id || insumos().length) {
              <dl class="linea-papel m-0 grid gap-2 border-t pt-3 text-[13px]">
                @if (a.observaciones) {
                  <div><dt class="rotulo text-texto-3">Observaciones</dt><dd class="m-0 whitespace-pre-line text-texto">{{ a.observaciones }}</dd></div>
                }
                @if (a.enlace_apoyo) {
                  <div><dt class="rotulo text-texto-3">Enlace de apoyo</dt>
                    <dd class="m-0 break-all"><a class="text-acento-texto underline" [href]="a.enlace_apoyo" target="_blank" rel="noopener">{{ a.enlace_apoyo }}</a></dd></div>
                }
                @if (a.activo_id) {
                  <div><dt class="rotulo text-texto-3">Activo de oficina</dt><dd class="m-0 text-texto">{{ activo() }}</dd></div>
                }
                @if (insumos().length) {
                  <div><dt class="rotulo text-texto-3">Insumos usados</dt>
                    <dd class="m-0 text-texto">@for (linea of insumos(); track $index) { <span class="block">{{ linea }}</span> }</dd></div>
                }
              </dl>
            }

            <div class="flex flex-wrap items-center gap-x-2.5 gap-y-2 text-[12.5px] text-texto-2">
              <span class="grid h-7 w-7 place-items-center rounded-full bg-superficie-3 font-titulo text-[10px] font-bold text-texto-2" aria-hidden="true">{{ iniciales() }}</span>
              <span>Atendió <b class="text-texto">{{ a.usuario_nombre }}</b>@if (a.colaborador_nombre) { con <b class="text-texto">{{ a.colaborador_nombre }}</b>}</span>
              <span class="linea-papel hidden h-px flex-1 border-b sm:block"></span>
              @if (a.fuera_de_turno) { <span class="sello sello-mini text-orange-700 dark:text-orange-400">Fuera de turno</span> }
            </div>
          </div>

          <!-- Stub: the técnico's ticket number and its barcode -->
          <div class="talon flex items-center justify-between gap-3 px-[18px] py-3 sm:flex-col sm:justify-between sm:px-2.5 sm:py-[18px] sm:text-center">
            <div class="min-w-0 sm:flex sm:flex-1 sm:flex-col sm:items-center sm:justify-center sm:gap-2">
              <span class="block font-titulo text-[10px] font-extrabold tracking-[.2em] opacity-75">Ticket Nº</span>
              <span class="block font-mono text-[30px] leading-none font-bold sm:text-[44px] sm:tracking-[-.01em]">#{{ numero() }}</span>
              <span class="mt-1 block font-mono text-xs font-semibold whitespace-nowrap opacity-85 sm:mt-0">{{ nombreCorto() }}<span class="sm:hidden"> · </span><br class="hidden sm:block">{{ a.fecha_registro | fecha }}</span>
            </div>
            <button type="button" class="codigo shrink-0" [class.escaneando]="escaneando()" (click)="escanear()"
                    [style.--ancho.px]="anchoCodigo(anchoCelular)" [style.--ancho-escritorio.px]="anchoCodigo(anchoEscritorio)"
                    [attr.aria-label]="'Código de barras del ticket ' + numero()">
              <svg [attr.viewBox]="'0 0 ' + codigo().modulos + ' 40'" preserveAspectRatio="none" shape-rendering="crispEdges" fill="#1c2333" aria-hidden="true">
                @for (b of codigo().barras; track $index) { <rect [attr.x]="b.x" y="0" [attr.width]="b.ancho" height="40" /> }
              </svg>
              <span class="laser" aria-hidden="true"></span>
            </button>
          </div>

          @if (a.estado === 'pendiente') {
            <span class="sello text-amber-600 dark:text-amber-400" aria-hidden="true">Pendiente</span>
          } @else {
            <span class="sello text-green-700 dark:text-green-400" aria-hidden="true">Resuelta</span>
          }
          <span class="sr-only">Estado: {{ a.estado === 'pendiente' ? (pendiente() || 'Pendiente') : 'Resuelta' }}{{ a.fuera_de_turno ? ', fuera de turno' : '' }}</span>
        </article>
      </div>

      @if (globo()) {
        <p class="entra-flotante absolute right-2 bottom-[72px] z-10 m-0 w-60 rounded-xl bg-[#1c2333] px-3 py-2.5 text-[13px] text-white shadow-lg sm:bottom-[86px]" role="status">
          <b class="block font-titulo text-xs text-[#7ee2a8]">✓ Escaneado</b>Ticket #{{ numero() }} de {{ a.usuario_nombre }}
        </p>
      }
      @if (confeti().length) {
        <div class="pointer-events-none absolute inset-x-0 top-0 h-0" aria-hidden="true">
          @for (c of confeti(); track $index) { <i class="confeti" [style.left.%]="c.x" [style.background]="c.color" [style.animation-delay.s]="c.retraso"></i> }
        </div>
      }
    </div>

    <div class="mt-3.5 flex flex-wrap justify-center gap-2">
      @if (a.estado === 'pendiente') {
        @if (puedeResolver()) {
          <button class="btn-primario min-h-11" type="submit" form="form-resolver" [disabled]="resolviendo() || !solucion().trim()">
            {{ resolviendo() ? 'Guardando…' : 'Marcar como resuelta' }}
          </button>
        }
      } @else if (editable()) {
        <button class="btn-secundario min-h-11" type="button" (click)="editar.emit()"><app-icono nombre="editar" [tamano]="16" /> Editar</button>
      }
      @if (puedeRegistrar()) {
        <button class="btn-secundario min-h-11" type="button" (click)="parecida.emit()"><app-icono nombre="copiar" [tamano]="16" /> Registrar una parecida</button>
      }
      @if (puedeReclasificar()) {
        <button class="btn-secundario min-h-11" type="button" (click)="reclasificar.emit()"><app-icono nombre="capas" [tamano]="16" /> Reclasificar área</button>
      }
      @if (puedeEliminar()) {
        <button class="btn-secundario min-h-11 text-critico-texto" type="button" [disabled]="eliminando()" (click)="eliminar.emit()"
                [attr.aria-label]="eliminando() ? 'Eliminando…' : 'Eliminar atención'" [title]="eliminando() ? 'Eliminando…' : 'Eliminar'">
          <app-icono nombre="eliminar" [tamano]="16" />
        </button>
      }
    </div>
  `,
})
export class TicketSoporteComponent implements OnInit {
  readonly atencion = input.required<AtencionSoporte>();
  /** Only the owner edits or deletes (backend rule) */
  readonly puedeEditar = input(false);
  readonly eliminando = input(false);
  /** Known office assets (picker list) to name the linked one */
  readonly activos = input<ReadonlyMap<number, OpcionActivo>>(new Map());
  /** Owner, assignee or soporte_gestion: a pending ticket closes here with its solución */
  readonly puedeResolver = input(false);
  readonly resolviendo = input(false);
  /** soporte_atenciones editar: "Registrar una parecida" opens Nueva atención with this área and category */
  readonly puedeRegistrar = input(false);
  /** soporte_gestion editar: change only the área of any attention */
  readonly puedeReclasificar = input(false);
  readonly editar = output<void>();
  readonly resolver = output<string>();
  readonly eliminar = output<void>();
  readonly parecida = output<void>();
  readonly reclasificar = output<void>();

  private readonly destroyRef = inject(DestroyRef);

  protected readonly solucion = signal('');
  protected readonly escaneando = signal(false);
  protected readonly globo = signal(false);
  protected readonly confeti = signal<{ x: number; color: string; retraso: number }[]>([]);
  protected readonly anchoEscritorio = ANCHO_CODIGO_ESCRITORIO;
  protected readonly anchoCelular = ANCHO_CODIGO_CELULAR;
  private temporizador: ReturnType<typeof setTimeout> | undefined;

  protected readonly editable = computed(() => editableEnSoporte(this.atencion(), this.puedeEditar()));
  /** Same rules as before the ticket: a pending one from a lab is returned there, not deleted */
  protected readonly puedeEliminar = computed(() => {
    const a = this.atencion();
    return a.estado === 'pendiente' ? this.puedeEditar() && a.atencion_lab_id === null : this.editable();
  });
  protected readonly pendiente = computed(() => etiquetaPendiente(this.atencion()));
  protected readonly activo = computed(() => {
    const id = this.atencion().activo_id;
    return id ? textoActivo(id, this.activos()) : '';
  });
  protected readonly insumos = computed(() => detalleInsumos(this.atencion().insumos_usados ?? []));

  /** The técnico's own count; the database id until the API sends it */
  protected readonly numero = computed(() => this.atencion().numero_tecnico ?? this.atencion().id);
  /** Round numbers (#100, #200…) get a golden stub */
  protected readonly hito = computed(() => this.numero() > 0 && this.numero() % 100 === 0);
  protected readonly codigo = computed(() => codigoBarrasNumero(this.numero()));

  protected readonly area = computed(() => this.atencion().area_nombre || this.atencion().area_solicitante);
  /** "Sector › Dependencia" above the área, like the Django ticket */
  protected readonly ruta = computed(() => {
    const a = this.atencion();
    return [a.grupo_padre_nombre, a.grupo_nombre].filter(Boolean).join(' › ');
  });
  protected readonly iconoCategoria = computed(() => ICONO_CATEGORIA[this.atencion().categoria] ?? 'masAcciones');
  protected readonly medio = computed(() => opcionAtencion(MEDIOS_ATENCION, this.atencion().medio_solicitud));
  protected readonly solicitante = computed(() => opcionAtencion(SOLICITANTES_ATENCION, this.atencion().usuario_solicitante));
  private readonly palabras = computed(() => (this.atencion().usuario_nombre ?? '').trim().split(/\s+/).filter(Boolean));
  protected readonly iniciales = computed(() => this.palabras().slice(0, 2).map((p) => p[0]).join('').toUpperCase());
  /** "Carla B." for the stub */
  protected readonly nombreCorto = computed(() => {
    const [nombre = '', apellido = ''] = this.palabras();
    return apellido ? `${nombre} ${apellido[0]}.` : nombre;
  });

  ngOnInit(): void {
    const quieto = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (this.hito() && !quieto) {
      this.confeti.set(Array.from({ length: PIEZAS_CONFETI }, (_, i) => ({
        x: Math.random() * 100, color: COLORES_CONFETI[i % COLORES_CONFETI.length], retraso: 0.4 + Math.random() * 0.5,
      })));
      const fin = setTimeout(() => this.confeti.set([]), 2600);
      this.destroyRef.onDestroy(() => clearTimeout(fin));
    }
    this.destroyRef.onDestroy(() => clearTimeout(this.temporizador));
  }

  /** Whole pixels per bar, as wide as the label allows: blurred half pixels stop scanners */
  protected anchoCodigo(maximo: number): number {
    const modulos = this.codigo().modulos;
    return modulos * Math.max(1, Math.floor(maximo / modulos));
  }

  /** Tapping the barcode plays a scanner: the laser sweeps and the ticket "validates" */
  protected escanear(): void {
    this.escaneando.set(false);
    setTimeout(() => this.escaneando.set(true));
    clearTimeout(this.temporizador);
    this.globo.set(false);
    this.temporizador = setTimeout(() => {
      this.globo.set(true);
      this.temporizador = setTimeout(() => this.globo.set(false), GLOBO_MS);
    }, 450);
  }

  protected enviarSolucion(): void {
    const solucion = this.solucion().trim();
    if (solucion && !this.resolviendo()) this.resolver.emit(solucion);
  }
}
