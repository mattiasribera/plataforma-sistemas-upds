import { Component, computed, effect, input, output, signal, untracked, WritableSignal } from '@angular/core';
import { CampoFechaComponent, diaPermitido, textoFechaBloqueada } from '../../compartido/campo-fecha.component';
import { IconoComponent } from '../../compartido/icono.component';
import { FormsModule } from '@angular/forms';
import { hoyIso } from '../../core/fechas';
import { NuevaAtencionSoporte, UsuarioSoporte } from '../../core/soporte.service';
import { ICONO_CATEGORIA, MEDIOS_ATENCION, ORDEN_CATEGORIAS, SOLICITANTES_ATENCION } from './catalogo-atencion';
import { PreseleccionAtencion } from './preseleccion-atencion';
import { ComboAreaSoporteComponent } from './combo-area-soporte.component';
import { claveDestino, DestinoSoporte } from './selector-area-soporte.component';

/** Classes of a radio option drawn as a tile; `relative` keeps its sr-only radio inside
 *  the scrolling main (positioned against the page it would stretch the document on phones) */
const OPCION = 'toque relative flex cursor-pointer items-center gap-2 rounded-control border px-3 py-2 text-sm leading-tight transition has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-foco';
const OPCION_ON = 'border-acento bg-acento-suave font-semibold text-acento-texto';
const OPCION_OFF = 'border-borde bg-superficie text-texto-2 hover:bg-superficie-2';

/**
 * Formulario de nueva atención de Soporte (presentacional), en tres bloques: dónde (área,
 * medio, solicitante), qué pasó (categoría, descripción) y cómo se resolvió (solución,
 * obligatoria). Se registra una atención por vez y siempre queda resuelta. Colaborador,
 * fecha (hoy), observaciones y enlace van plegados en "Más datos". El botón "Registrar atención"`n * vive en la barra fija de la página (`form="form-nueva-atencion"`).
 */
@Component({
  selector: 'app-nueva-atencion-soporte-form',
  imports: [CampoFechaComponent, ComboAreaSoporteComponent, FormsModule, IconoComponent],
  template: `
    <form class="space-y-3" id="form-nueva-atencion" (ngSubmit)="registrar()">
      <section class="tarjeta p-4" aria-labelledby="na-b1">
        <h2 id="na-b1" class="mb-1 flex items-center gap-2 text-sm font-semibold text-texto">
          <span [class]="claseNumero(listoDonde())" aria-hidden="true">@if (listoDonde()) { <app-icono nombre="check" [tamano]="14" /> } @else { 1 }</span>
          Dónde
        </h2>
        <app-combo-area-soporte idCampo="na-area" [destinos]="destinos()" [seleccion]="destino()" (seleccionChange)="destino.set($event); error.set('')" />
        <!-- Two questions side by side; the rule between them keeps them from reading as one group -->
        <div class="mt-3 grid gap-3 sm:grid-cols-2 sm:gap-x-6">
          <fieldset class="min-w-0">
            <legend class="etiqueta">¿Cómo te llegó?</legend>
            <div class="grid grid-cols-2 gap-1.5">
              @for (m of medios; track m.valor) {
                <label [class]="claseOpcion(medio() === m.valor)">
                  <input class="sr-only" type="radio" name="medio" [value]="m.valor" [checked]="medio() === m.valor" (change)="medio.set(m.valor)">
                  <app-icono [nombre]="m.icono" [tamano]="16" /> {{ m.texto }}
                </label>
              }
            </div>
          </fieldset>
          <fieldset class="min-w-0 border-borde sm:border-l sm:pl-6">
            <legend class="etiqueta">¿Quién pidió?</legend>
            <div class="grid grid-cols-2 gap-1.5">
              @for (s of solicitantes; track s.valor) {
                <label [class]="claseOpcion(solicitante() === s.valor)">
                  <input class="sr-only" type="radio" name="solicitante" [value]="s.valor" [checked]="solicitante() === s.valor" (change)="solicitante.set(s.valor)">
                  <app-icono [nombre]="s.icono" [tamano]="16" /> {{ s.texto }}
                </label>
              }
            </div>
          </fieldset>
        </div>
      </section>

      <section class="tarjeta p-4" aria-labelledby="na-b2">
        <h2 id="na-b2" class="mb-1 flex items-center gap-2 text-sm font-semibold text-texto">
          <span [class]="claseNumero(listoQue())" aria-hidden="true">@if (listoQue()) { <app-icono nombre="check" [tamano]="14" /> } @else { 2 }</span>
          Qué pasó
        </h2>
        <fieldset class="min-w-0">
          <legend class="etiqueta">Categoría</legend>
          <div class="grid grid-cols-2 gap-1.5 xl:grid-cols-4">
            @for (c of categorias; track c) {
              <label [class]="claseOpcion(categoria() === c)">
                <input class="sr-only" type="radio" name="categoria" [value]="c" [checked]="categoria() === c" (change)="elegirCategoria(c)">
                <app-icono class="shrink-0" [nombre]="iconoCategoria[c]" [tamano]="16" /> <span class="min-w-0 [overflow-wrap:anywhere]">{{ textoCategoria(c) }}</span>
              </label>
            }
          </div>
        </fieldset>
        @if (categoria() && cantidadParecidas() !== null) {
          <div class="mt-2 lg:hidden">
            @if (cantidadParecidas()) {
              <button type="button" class="btn-secundario min-h-11 w-full justify-between" (click)="verParecidas.emit()">
                <span>Ver tus {{ cantidadParecidas() }} parecidas</span><app-icono nombre="siguiente" [tamano]="16" />
              </button>
            } @else {
              <p class="rounded-control bg-superficie-3 px-3 py-2 text-xs text-texto-2">Todavía no tienes registros en {{ categoria() }}.</p>
            }
          </div>
        }
        <label class="etiqueta mt-3" for="na-desc">Descripción</label>
        <textarea class="campo" id="na-desc" name="descripcion" rows="3" maxlength="1000" placeholder="Ej.: No podía imprimir desde su equipo"
                  [class.relleno]="rellenado()" [ngModel]="descripcion()" (ngModelChange)="editar(descripcion, $event)"></textarea>
      </section>

      <section class="tarjeta p-4" aria-labelledby="na-b3">
        <h2 id="na-b3" class="mb-1 flex items-center gap-2 text-sm font-semibold text-texto">
          <span [class]="claseNumero(listoSolucion())" aria-hidden="true">@if (listoSolucion()) { <app-icono nombre="check" [tamano]="14" /> } @else { 3 }</span>
          Cómo se resolvió
        </h2>
        <label class="etiqueta" for="na-sol">Solución</label>
        <textarea class="campo" id="na-sol" name="solucion" rows="3" maxlength="1000" placeholder="¿Qué hiciste para resolverla?"
                  [class.relleno]="rellenado()" [ngModel]="solucion()" (ngModelChange)="editar(solucion, $event)"></textarea>
        @if (anterior()) {
          <p class="mt-2 flex flex-wrap items-center gap-2 text-sm text-texto-2" role="status">
            {{ anterior()!.reemplazo ? 'Se reemplazaron la descripción y la solución.' : 'Se rellenaron la descripción y la solución.' }}
            <button class="btn-fantasma btn-sm" type="button" (click)="deshacer()"><app-icono nombre="deshacer" [tamano]="16" /> Deshacer</button>
          </p>
        }
      </section>

      <details class="tarjeta group">
        <summary class="toque flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm text-texto-2 [&::-webkit-details-marker]:hidden">
          <span>Más datos <span class="text-texto-3">· colaborador, fecha, observaciones, enlace</span></span>
          <app-icono class="transition group-open:rotate-180" nombre="abajo" [tamano]="16" />
        </summary>
        <div class="space-y-3 px-4 pb-4">
          <div class="grid gap-3 sm:grid-cols-2">
            <div>
              <label class="etiqueta" for="na-col">Colaborador (opcional)</label>
              <select class="campo" id="na-col" name="colaborador" [ngModel]="colaborador()" (ngModelChange)="colaborador.set($event)">
                <option [ngValue]="null">— Sin colaborador —</option>
                @for (u of usuarios(); track u.id) { <option [ngValue]="u.id">{{ u.display_name }}</option> }
              </select>
            </div>
            <div>
              <label class="etiqueta" for="na-fec">Fecha</label>
              <app-campo-fecha inputId="na-fec" [valor]="fecha() || null" (valorChange)="fecha.set($event ?? '')" sinDomingos [feriados]="feriados()" />
            </div>
          </div>
          <div>
            <label class="etiqueta" for="na-obs">Observaciones (opcional)</label>
            <textarea class="campo" id="na-obs" name="observaciones" rows="2" maxlength="2000" [ngModel]="observaciones()" (ngModelChange)="observaciones.set($event)"></textarea>
          </div>
          <div>
            <label class="etiqueta" for="na-enl">Enlace de apoyo (opcional)</label>
            <input class="campo" id="na-enl" name="enlace" placeholder="https://intranet..." [ngModel]="enlace()" (ngModelChange)="enlace.set($event)">
          </div>
        </div>
      </details>

      @if (error()) { <p class="text-sm text-critico-texto" role="alert">{{ error() }}</p> }

    </form>
  `,
  styles: `
    .relleno { animation: relleno 1.2s var(--curva-salida, ease-out); }
    @keyframes relleno { from { background-color: var(--color-acento-suave); } }
  `,
})
export class NuevaAtencionSoporteFormComponent {
  readonly destinos = input<DestinoSoporte[]>([]);
  /** Possible collaborators, without the current user */
  readonly usuarios = input<UsuarioSoporte[]>([]);
  readonly miUsuarioId = input<number | null>(null);

  /** Feriados (fecha → descripción) blocked in the date picker, like Sundays */
  readonly feriados = input<ReadonlyMap<string, string>>(new Map<string, string>());
  /** Área chosen from the asset ficha (`?area_id=`), applied once to the blank form */
  readonly preseleccion = input<PreseleccionAtencion | null>(null);
  /** Category of "Registrar una parecida" (`?categoria=`), chosen once on the blank form */
  readonly categoriaInicial = input<string | null>(null);
  /** Own solved tickets of the chosen category (phone button); null while loading or failed */
  readonly cantidadParecidas = input<number | null>(null);

  readonly registrarAtencion = output<NuevaAtencionSoporte>();
  readonly categoriaCambio = output<string>();
  readonly verParecidas = output<void>();

  protected readonly categorias = ORDEN_CATEGORIAS;
  protected readonly iconoCategoria = ICONO_CATEGORIA;
  protected readonly medios = MEDIOS_ATENCION;
  protected readonly solicitantes = SOLICITANTES_ATENCION;

  protected readonly destino = signal<DestinoSoporte | null>(null);
  protected readonly medio = signal('Interno');
  protected readonly solicitante = signal('ADM');
  protected readonly categoria = signal('');
  protected readonly descripcion = signal('');
  protected readonly solucion = signal('');
  protected readonly observaciones = signal('');
  protected readonly enlace = signal('');
  protected readonly colaborador = signal<number | null>(null);
  protected readonly fecha = signal(hoyIso());
  protected readonly error = signal('');
  /** Text before the last suggestion was applied, for "Deshacer" */
  protected readonly anterior = signal<{ descripcion: string; solucion: string; reemplazo: boolean } | null>(null);
  /** Brief highlight of the fields a suggestion filled */
  protected readonly rellenado = signal(false);

  protected readonly listoDonde = computed(() => this.destino() !== null);
  protected readonly listoQue = computed(() => !!this.categoria() && !!this.descripcion().trim());
  protected readonly listoSolucion = computed(() => !!this.solucion().trim());
  /** Something typed or chosen by hand that a navigation would lose (medio, solicitante and fecha have defaults) */
  readonly conCambios = computed(() =>
    (!!this.categoria() && this.categoria() !== this.categoriaInicial()) || [this.descripcion(), this.solucion(), this.observaciones(), this.enlace()].some((t) => !!t.trim()),
  );
  /** Required fields still empty, in form order: the page keeps "Registrar atención" disabled until none is left */
  readonly faltan = computed(() => [
    ...(this.listoDonde() ? [] : ['área']),
    ...(this.categoria() ? [] : ['categoría']),
    ...(this.descripcion().trim() ? [] : ['descripción']),
    ...(this.listoSolucion() ? [] : ['solución']),
  ]);

  /** Today, or the closest previous allowed day when today is a Sunday or feriado (the form records work done) */
  private readonly fechaPorDefecto = computed(() => diaPermitido(hoyIso(), -1, this.feriados()));
  /** Default last put in the date field; replaced when the feriados arrive, kept once the user picks a date */
  private defectoAplicado = '';
  private preseleccionAplicada = false;
  private categoriaAplicada = false;

  constructor() {
    this.defectoAplicado = this.fechaPorDefecto();
    this.fecha.set(this.defectoAplicado);
    effect(() => {
      const p = this.preseleccion();
      untracked(() => this.aplicarPreseleccion(p));
    });
    effect(() => {
      const c = this.categoriaInicial();
      untracked(() => this.aplicarCategoriaInicial(c));
    });
    // The feriados may load after the form: move an untouched default off a newly blocked day
    effect(() => {
      const defecto = this.fechaPorDefecto();
      untracked(() => {
        if (this.fecha() === this.defectoAplicado) this.fecha.set(defecto);
        this.defectoAplicado = defecto;
      });
    });
  }

  /** "Redes/Conectividad" may break after the slash on narrow tiles instead of spilling out */
  protected textoCategoria(c: string): string {
    return c.replaceAll('/', '/\u200b');
  }

  protected claseOpcion(activa: boolean): string {
    return `${OPCION} ${activa ? OPCION_ON : OPCION_OFF}`;
  }

  protected claseNumero(listo: boolean): string {
    const base = 'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold';
    return `${base} ${listo ? 'bg-ok-fondo text-ok-texto' : 'bg-acento-suave text-acento-texto'}`;
  }

  protected elegirCategoria(c: string): void {
    this.categoria.set(c);
    this.error.set('');
    this.categoriaCambio.emit(c);
  }

  /** Typing by hand ends the chance to undo a suggestion */
  protected editar(campo: WritableSignal<string>, valor: string): void {
    campo.set(valor);
    this.anterior.set(null);
    this.error.set('');
  }

  /** Copies a similar ticket into the description and the solution (the parent calls it) */
  aplicarSugerencia(descripcion: string, solucion: string): void {
    const previa = { descripcion: this.descripcion(), solucion: this.solucion() };
    this.anterior.set({ ...previa, reemplazo: !!(previa.descripcion.trim() || previa.solucion.trim()) });
    this.descripcion.set(descripcion);
    this.solucion.set(solucion);
    this.error.set('');
    this.rellenado.set(false);
    setTimeout(() => this.rellenado.set(true));
  }

  protected deshacer(): void {
    const previa = this.anterior();
    if (!previa) return;
    this.descripcion.set(previa.descripcion);
    this.solucion.set(previa.solucion);
    this.anterior.set(null);
  }

  /** After a save: a blank attention that keeps medio, solicitante, colaborador and fecha */
  limpiar(): void {
    this.destino.set(null);
    this.categoria.set('');
    this.descripcion.set('');
    this.solucion.set('');
    this.observaciones.set('');
    this.enlace.set('');
    this.anterior.set(null);
    this.error.set('');
    this.categoriaCambio.emit('');
  }

  private aplicarCategoriaInicial(c: string | null): void {
    if (!c || this.categoriaAplicada || !ORDEN_CATEGORIAS.includes(c)) return;
    this.categoriaAplicada = true;
    this.elegirCategoria(c);
  }

  private aplicarPreseleccion(p: PreseleccionAtencion | null): void {
    if (!p || this.preseleccionAplicada || p.area_id === null) return;
    this.preseleccionAplicada = true;
    const clave = claveDestino(p.area_id, null);
    this.destino.set(this.destinos().find((d) => d.clave === clave) ?? null);
  }

  protected registrar(): void {
    const atencion = this.validar();
    if (atencion) this.registrarAtencion.emit(atencion);
  }

  private validar(): NuevaAtencionSoporte | null {
    const destino = this.destino();
    const descripcion = this.descripcion().trim();
    const solucion = this.solucion().trim();
    const categoria = this.categoria();
    const colaborador = this.colaborador();
    let error = '';
    if (!destino) error = 'Elige un área o dependencia.';
    else if (!categoria) error = 'Elige una categoría.';
    else if (!descripcion) error = 'Falta la descripción.';
    else if (!solucion) error = 'Falta la solución: escribe qué hiciste para resolverla.';
    else if (colaborador !== null && colaborador === this.miUsuarioId()) error = 'No puedes ser tu propio colaborador.';
    else error = errorFechaAtencion(this.fecha(), this.feriados());
    this.error.set(error);
    if (error || !destino) return null;
    const observaciones = this.observaciones().trim();
    const enlace = this.enlace().trim();
    return {
      area_solicitante: '',
      grupo_padre_id: destino.grupo_padre_id,
      grupo_id: destino.grupo_id,
      area_id: destino.area_id,
      medio_solicitud: this.medio(),
      usuario_solicitante: this.solicitante(),
      categoria,
      descripcion,
      solucion,
      observaciones: observaciones || null,
      enlace_apoyo: enlace || null,
      colaborador_id: colaborador,
      fecha_registro: this.fecha() || this.fechaPorDefecto(),
      estado: 'resuelta',
      prioridad: null,
      motivo_pendiente: null,
      activo_id: null,
      guia_id: null,
    };
  }
}

/** Inline error when the attention date is a Sunday or feriado, or '' */
function errorFechaAtencion(fecha: string, feriados: ReadonlyMap<string, string>): string {
  const texto = textoFechaBloqueada(fecha, feriados);
  return texto ? `${texto}. Elige otro día.` : '';
}
