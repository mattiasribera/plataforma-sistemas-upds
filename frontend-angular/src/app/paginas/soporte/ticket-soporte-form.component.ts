import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, input, OnInit, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { BotonGuardarDirective } from '../../compartido/boton-guardar.directive';
import { CampoFechaComponent } from '../../compartido/campo-fecha.component';
import { IconoComponent } from '../../compartido/icono.component';
import { ArbolJerarquia, AtencionSoporte, CambiosAtencionSoporte, UsuarioSoporte } from '../../core/soporte.service';
import { MEDIOS_ATENCION, OpcionAtencion, opcionAtencion, ORDEN_CATEGORIAS, SOLICITANTES_ATENCION } from './catalogo-atencion';
import { ComboAreaSoporteComponent } from './combo-area-soporte.component';
import { claveDestino, DestinoSoporte, destinosDeArbol } from './selector-area-soporte.component';

/** Fields the edit mode tracks to mark what changed */
type Campo = 'area' | 'categoria' | 'medio' | 'solicitante' | 'descripcion' | 'solucion' | 'observaciones' | 'enlace' | 'colaborador' | 'fecha';

/**
 * Ticket de una atención en modo edición (presentacional): el mismo papel y talón que el
 * ticket, con sus datos convertidos en campos punteados. Marca "Modificado" en lo que se
 * cambió. Emite solo los campos con valor, como el formulario de Django; la página guarda.
 * El activo de oficina ya no se edita (se está retirando): su vínculo se conserva.
 */
@Component({
  selector: 'app-ticket-soporte-form',
  imports: [BotonGuardarDirective, CampoFechaComponent, ComboAreaSoporteComponent, FormsModule, IconoComponent, NgTemplateOutlet],
  styleUrl: './ticket-papel.css',
  styles: `
    .campo-papel { background: color-mix(in srgb, var(--papel) 70%, white); border-style: dashed; border-color: var(--papel-perfo); }
    :host-context(.oscuro) .campo-papel { background: color-mix(in srgb, var(--papel) 80%, black); }
    /* The área search and the date picker draw their own field: same dashed paper look */
    .campo-hijo ::ng-deep .campo { background: color-mix(in srgb, var(--papel) 70%, white); border-style: dashed; border-color: var(--papel-perfo); }
    :host-context(.oscuro) .campo-hijo ::ng-deep .campo { background: color-mix(in srgb, var(--papel) 80%, black); }
  `,
  template: `
    <form (ngSubmit)="enviar()" [attr.aria-label]="'Editar ticket ' + numero()">
      <div class="sombra">
        <div class="ticket" style="--alto-talon: 92px">
          <div class="cuerpo flex min-w-0 flex-col gap-4 px-4 pt-5 pb-5 sm:gap-3 sm:px-[22px] sm:pb-[18px]">
            <div class="flex items-center gap-2">
              <p class="rotulo m-0 text-acento-texto">Soporte técnico<span class="hidden sm:inline"> · UPDS</span></p>
              <span class="ml-auto inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-0.5 font-titulo text-[10.5px] font-bold tracking-wider text-amber-800 uppercase dark:bg-amber-400/15 dark:text-amber-300">
                <app-icono nombre="editar" [tamano]="12" /> Editando
              </span>
            </div>

            <div>
              <label class="rotulo mb-1 text-texto-3" for="ed-area">Área @if (cambio('area')) { <ng-container [ngTemplateOutlet]="modificado" /> }</label>
              <app-combo-area-soporte class="campo-hijo" idCampo="ed-area" [conEtiqueta]="false" [destinos]="destinos()" [seleccion]="destino()" (seleccionChange)="destino.set($event)" />
            </div>

            <div class="grid gap-3 sm:grid-cols-3">
              <div>
                <label class="rotulo mb-1 text-texto-3" for="ed-cat">Categoría @if (cambio('categoria')) { <ng-container [ngTemplateOutlet]="modificado" /> }</label>
                <select class="campo campo-papel" id="ed-cat" name="categoria" [ngModel]="categoria()" (ngModelChange)="categoria.set($event)">
                  @for (c of categorias; track c) { <option [value]="c">{{ c }}</option> }
                </select>
              </div>
              <div>
                <label class="rotulo mb-1 text-texto-3" for="ed-medio">Llegó por @if (cambio('medio')) { <ng-container [ngTemplateOutlet]="modificado" /> }</label>
                <select class="campo campo-papel" id="ed-medio" name="medio" [ngModel]="medio()" (ngModelChange)="medio.set($event)">
                  @for (m of medios(); track m.valor) { <option [value]="m.valor">{{ m.texto }}</option> }
                </select>
              </div>
              <div>
                <label class="rotulo mb-1 text-texto-3" for="ed-sol-por">Pidió @if (cambio('solicitante')) { <ng-container [ngTemplateOutlet]="modificado" /> }</label>
                <select class="campo campo-papel" id="ed-sol-por" name="solicitante" [ngModel]="solicitante()" (ngModelChange)="solicitante.set($event)">
                  @for (s of solicitantes(); track s.valor) { <option [value]="s.valor">{{ s.texto }}</option> }
                </select>
              </div>
            </div>

            <div class="grid gap-3 sm:grid-cols-2">
              <div>
                <label class="rotulo mb-1 text-texto-3" for="ed-desc">Qué pasó @if (cambio('descripcion')) { <ng-container [ngTemplateOutlet]="modificado" /> }</label>
                <textarea class="campo campo-papel min-h-20" id="ed-desc" name="descripcion" rows="3" maxlength="1000" [ngModel]="descripcion()" (ngModelChange)="descripcion.set($event)"></textarea>
              </div>
              <div>
                <label class="rotulo mb-1 text-ok-texto" for="ed-sol">Cómo se resolvió @if (cambio('solucion')) { <ng-container [ngTemplateOutlet]="modificado" /> }</label>
                <textarea class="campo campo-papel min-h-20" id="ed-sol" name="solucion" rows="3" maxlength="1000" [ngModel]="solucion()" (ngModelChange)="solucion.set($event)"></textarea>
              </div>
            </div>

            <div class="grid gap-3 sm:grid-cols-2">
              <div>
                <label class="rotulo mb-1 text-texto-3" for="ed-col">Colaborador @if (cambio('colaborador')) { <ng-container [ngTemplateOutlet]="modificado" /> }</label>
                <select class="campo campo-papel" id="ed-col" name="colaborador" [ngModel]="colaborador()" (ngModelChange)="colaborador.set($event)">
                  <option [ngValue]="null">Sin colaborador</option>
                  @for (u of usuarios(); track u.id) { <option [ngValue]="u.id">{{ u.display_name }}</option> }
                </select>
              </div>
              <div>
                <label class="rotulo mb-1 text-texto-3" for="ed-fec">Fecha @if (cambio('fecha')) { <ng-container [ngTemplateOutlet]="modificado" /> }</label>
                <app-campo-fecha class="campo-hijo" inputId="ed-fec" [valor]="fecha() || null" (valorChange)="fecha.set($event ?? '')" />
              </div>
              <div>
                <label class="rotulo mb-1 text-texto-3" for="ed-obs">Observaciones @if (cambio('observaciones')) { <ng-container [ngTemplateOutlet]="modificado" /> }</label>
                <input class="campo campo-papel" id="ed-obs" name="observaciones" maxlength="2000" [ngModel]="observaciones()" (ngModelChange)="observaciones.set($event)">
              </div>
              <div>
                <label class="rotulo mb-1 text-texto-3" for="ed-enl">Enlace de apoyo @if (cambio('enlace')) { <ng-container [ngTemplateOutlet]="modificado" /> }</label>
                <input class="campo campo-papel" id="ed-enl" name="enlace" type="url" [ngModel]="enlace()" (ngModelChange)="enlace.set($event)">
              </div>
            </div>

            @if (error()) { <p class="m-0 rounded-control bg-critico-fondo px-3 py-2 text-sm text-critico-texto" role="alert">{{ error() }}</p> }
          </div>

          <!-- Stub: unchanged while editing -->
          <div class="talon flex items-center justify-between gap-3 px-[18px] py-3 sm:flex-col sm:justify-center sm:gap-2 sm:px-2.5 sm:py-[18px] sm:text-center">
            <div class="min-w-0 sm:flex sm:flex-col sm:items-center sm:gap-2">
              <span class="block font-titulo text-[10px] font-extrabold tracking-[.2em] opacity-75">Ticket Nº</span>
              <span class="block font-mono text-[30px] leading-none font-bold sm:text-[44px] sm:tracking-[-.01em]">#{{ numero() }}</span>
            </div>
            <span class="font-mono text-xs font-semibold whitespace-nowrap opacity-85 sm:whitespace-normal">{{ nombreCorto() }}</span>
          </div>
        </div>
      </div>

      <div class="mt-3.5 flex justify-center gap-2">
        <button class="btn-secundario min-h-11 flex-1 sm:flex-none" type="button" (click)="cancelar.emit()">Cancelar</button>
        <button class="btn-primario min-h-11 flex-1 sm:flex-none" type="submit" [disabled]="guardando() || !hayCambios()"
                [appBotonGuardar]="guardando()" [guardado]="guardado()">Guardar cambios</button>
      </div>
    </form>

    <ng-template #modificado>
      <span class="ml-1 rounded-full bg-amber-100 px-1.5 py-px font-texto text-[10px] font-semibold tracking-normal text-amber-800 normal-case dark:bg-amber-400/15 dark:text-amber-300">Modificado</span>
    </ng-template>
  `,
})
export class TicketSoporteFormComponent implements OnInit {
  readonly atencion = input.required<AtencionSoporte>();
  readonly arbol = input<ArbolJerarquia | null>(null);
  /** Possible collaborators (active Técnicos and Jefes) */
  readonly usuarios = input<UsuarioSoporte[]>([]);
  readonly guardando = input(false);
  /** Shows "✓ Guardado" on the button after the parent saved */
  readonly guardado = input(false);
  readonly guardar = output<CambiosAtencionSoporte>();
  readonly cancelar = output<void>();

  protected readonly categorias = ORDEN_CATEGORIAS;
  /** Known options plus the stored value when it is an old one (imported data keeps showing) */
  protected readonly medios = computed(() => conActual(MEDIOS_ATENCION, this.atencion().medio_solicitud));
  protected readonly solicitantes = computed(() => conActual(SOLICITANTES_ATENCION, this.atencion().usuario_solicitante));

  protected readonly medio = signal('');
  protected readonly solicitante = signal('');
  protected readonly categoria = signal('');
  protected readonly descripcion = signal('');
  protected readonly solucion = signal('');
  protected readonly observaciones = signal('');
  protected readonly enlace = signal('');
  protected readonly colaborador = signal<number | null>(null);
  protected readonly fecha = signal('');
  protected readonly destino = signal<DestinoSoporte | null>(null);
  protected readonly error = signal('');

  protected readonly destinos = computed(() => destinosDeArbol(this.arbol()));
  protected readonly numero = computed(() => this.atencion().numero_tecnico ?? this.atencion().id);
  protected readonly nombreCorto = computed(() => {
    const [nombre = '', apellido = ''] = (this.atencion().usuario_nombre ?? '').trim().split(/\s+/);
    return apellido ? `${nombre} ${apellido[0]}.` : nombre;
  });
  private claveInicial: string | null = null;

  /** What differs from the saved attention, field by field */
  private readonly cambios = computed<Record<Campo, boolean>>(() => {
    const a = this.atencion();
    return {
      area: (this.destino()?.clave ?? null) !== this.claveInicial,
      categoria: this.categoria() !== a.categoria,
      medio: this.medio() !== a.medio_solicitud,
      solicitante: this.solicitante() !== a.usuario_solicitante,
      descripcion: this.descripcion() !== a.descripcion,
      solucion: this.solucion() !== (a.solucion ?? ''),
      observaciones: this.observaciones() !== (a.observaciones ?? ''),
      enlace: this.enlace() !== (a.enlace_apoyo ?? ''),
      colaborador: this.colaborador() !== a.colaborador_id,
      fecha: this.fecha() !== a.fecha_registro,
    };
  });
  protected readonly hayCambios = computed(() => Object.values(this.cambios()).some(Boolean));

  protected cambio(campo: Campo): boolean {
    return this.cambios()[campo];
  }

  ngOnInit(): void {
    const a = this.atencion();
    this.medio.set(a.medio_solicitud);
    this.solicitante.set(a.usuario_solicitante);
    this.categoria.set(a.categoria);
    this.descripcion.set(a.descripcion);
    this.solucion.set(a.solucion ?? '');
    this.observaciones.set(a.observaciones ?? '');
    this.enlace.set(a.enlace_apoyo ?? '');
    this.colaborador.set(a.colaborador_id);
    this.fecha.set(a.fecha_registro);
    const clave = claveDestino(a.area_id, a.grupo_id);
    const destino = this.destinos().find((d) => d.clave === clave) ?? null;
    this.destino.set(destino);
    this.claveInicial = destino?.clave ?? null;
  }

  protected enviar(): void {
    const destino = this.destino();
    if (!destino && this.atencion().grupo_padre_id === null) {
      this.error.set('Elige un área o dependencia de la lista.');
      return;
    }
    if (!this.categoria() || !this.descripcion().trim() || !this.solucion().trim()) {
      this.error.set('Completa la categoría, qué pasó y cómo se resolvió.');
      return;
    }
    this.error.set('');
    // Like Django `_cuerpo_edicion`: empty fields are left out (the backend keeps them)
    const cambios: CambiosAtencionSoporte = {};
    const textos = {
      medio_solicitud: this.medio(), usuario_solicitante: this.solicitante(), categoria: this.categoria(),
      descripcion: this.descripcion(), solucion: this.solucion(), observaciones: this.observaciones(),
      enlace_apoyo: this.enlace(), fecha_registro: this.fecha(),
    };
    for (const [campo, valor] of Object.entries(textos)) {
      if (valor) cambios[campo as keyof typeof textos] = valor;
    }
    if (destino) {
      cambios.grupo_padre_id = destino.grupo_padre_id;
      if (destino.grupo_id !== null) cambios.grupo_id = destino.grupo_id;
      if (destino.area_id !== null) cambios.area_id = destino.area_id;
    }
    const colaborador = this.colaborador();
    if (colaborador !== null) cambios.colaborador_id = colaborador;
    this.guardar.emit(cambios);
  }
}

/** The catalogue options, plus the stored value first when the catalogue no longer has it */
function conActual(opciones: readonly OpcionAtencion[], actual: string): readonly OpcionAtencion[] {
  return !actual || opciones.some((o) => o.valor === actual) ? opciones : [opcionAtencion(opciones, actual), ...opciones];
}
