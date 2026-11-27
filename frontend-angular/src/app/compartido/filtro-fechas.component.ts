import { A11yModule } from '@angular/cdk/a11y';
import { CdkConnectedOverlay, CdkOverlayOrigin, ConnectedPosition } from '@angular/cdk/overlay';
import { Component, computed, ElementRef, input, output, signal, viewChild } from '@angular/core';
import { environment } from '../../environments/environment';
import { fechaActual } from '../core/fechas';
import { CampoFechaComponent } from './campo-fecha.component';
import { IconoComponent } from './icono.component';
import { normalizarRango, PRESETS_RANGO, PresetRango, RangoFechas, rangoActivo, rangoPreset, textoRango } from './rango-fechas';

let siguienteId = 0;

const POSICIONES: ConnectedPosition[] = [
  { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: 4 },
  { originX: 'end', originY: 'bottom', overlayX: 'end', overlayY: 'top', offsetY: 4 },
  { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom', offsetY: -4 },
];

/**
 * Date-range filter for `app-barra-filtros` (DESIGN.md §9.8), projected into the bar:
 * one button "Fecha: Todas ▾" (or "Fecha: 01/10 – 13/10") that opens a small dialog
 * with quick presets, Desde/Hasta fields, "Limpiar" and "Aplicar". Changes are only
 * emitted on Aplicar, a preset or Limpiar. Escape or a click outside discards the
 * draft; focus returns to the button. The page adds the chip with `chipsRango()`.
 */
@Component({
  selector: 'app-filtro-fechas',
  imports: [CdkOverlayOrigin, CdkConnectedOverlay, A11yModule, IconoComponent, CampoFechaComponent],
  template: `
    <button #disparador type="button" cdkOverlayOrigin #origen="cdkOverlayOrigin" class="boton-filtro toque"
            [class.boton-filtro-activo]="activo()" aria-haspopup="dialog" [attr.aria-expanded]="abierto()"
            (click)="abierto() ? cerrar() : abrir()" (keydown.arrowDown)="abrir(); $event.preventDefault()">
      {{ etiqueta() }}: <b>{{ texto() }}</b>
      <app-icono nombre="abajo" [tamano]="14" />
    </button>

    <ng-template cdkConnectedOverlay [cdkConnectedOverlayOrigin]="origen" [cdkConnectedOverlayOpen]="abierto()"
                 [cdkConnectedOverlayPositions]="posiciones" [cdkConnectedOverlayHasBackdrop]="true"
                 cdkConnectedOverlayBackdropClass="cdk-overlay-transparent-backdrop" [cdkConnectedOverlayPush]="true"
                 (backdropClick)="cerrar()" (detach)="cerrar(false)" (overlayKeydown)="tecla($event)">
      <div role="dialog" aria-modal="true" [attr.aria-label]="'Filtrar por ' + etiqueta().toLowerCase()"
           class="w-[min(21rem,calc(100vw-1rem))] rounded-control border border-borde bg-superficie p-3 shadow-sombra-2" animate.enter="entra-flotante"
           cdkTrapFocus [cdkTrapFocusAutoCapture]="true">
        <div class="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Rangos rápidos">
          @for (p of presets; track p.clave) {
            <button type="button" class="chip-quitar toque pr-3" (click)="usarPreset(p.clave)">{{ p.texto }}</button>
          }
        </div>
        <div class="grid grid-cols-2 gap-2">
          <div>
            <label class="etiqueta" [for]="id + '-desde'">Desde</label>
            <app-campo-fecha [inputId]="id + '-desde'" [valor]="borrador().desde" [max]="borrador().hasta"
                             (valorChange)="borrador.set({ desde: $event, hasta: borrador().hasta })" />
          </div>
          <div>
            <label class="etiqueta" [for]="id + '-hasta'">Hasta</label>
            <app-campo-fecha [inputId]="id + '-hasta'" [valor]="borrador().hasta" [min]="borrador().desde"
                             (valorChange)="borrador.set({ desde: borrador().desde, hasta: $event })" />
          </div>
        </div>
        <div class="mt-3 flex items-center justify-between gap-2">
          <button type="button" class="btn-fantasma" [disabled]="!activo() && !borradorActivo()" (click)="limpiar()">Limpiar</button>
          <button type="button" class="btn-primario" (click)="aplicar()">Aplicar</button>
        </div>
      </div>
    </ng-template>
  `,
})
export class FiltroFechasComponent {
  readonly desde = input<string | null>(null);
  readonly hasta = input<string | null>(null);
  readonly etiqueta = input('Fecha');
  /** Applied range (Aplicar, preset or Limpiar) */
  readonly cambiar = output<RangoFechas>();

  protected readonly id = `filtro-fechas-${++siguienteId}`;
  protected readonly posiciones = POSICIONES;
  protected readonly presets = PRESETS_RANGO;
  protected readonly abierto = signal(false);
  protected readonly borrador = signal<RangoFechas>({ desde: null, hasta: null });
  private readonly disparador = viewChild.required<ElementRef<HTMLButtonElement>>('disparador');

  private readonly rango = computed<RangoFechas>(() => ({ desde: this.desde() || null, hasta: this.hasta() || null }));
  protected readonly activo = computed(() => rangoActivo(this.rango()));
  protected readonly borradorActivo = computed(() => rangoActivo(this.borrador()));
  protected readonly texto = computed(() => textoRango(this.rango(), this.hoy()));

  protected abrir(): void {
    this.borrador.set(this.rango());
    this.abierto.set(true);
  }

  protected cerrar(enfocar = true): void {
    if (!this.abierto()) return;
    this.abierto.set(false);
    if (enfocar) this.disparador().nativeElement.focus();
  }

  protected tecla(evento: KeyboardEvent): void {
    if (evento.key === 'Escape') {
      evento.preventDefault();
      this.cerrar();
    }
  }

  protected usarPreset(preset: PresetRango): void {
    this.emitir(rangoPreset(preset, this.hoy()));
  }

  protected aplicar(): void {
    this.emitir(normalizarRango(this.borrador()));
  }

  protected limpiar(): void {
    this.emitir({ desde: null, hasta: null });
  }

  private emitir(r: RangoFechas): void {
    this.cambiar.emit(r);
    this.cerrar();
  }

  private hoy(): string {
    return fechaActual(environment.zonaHoraria);
  }
}
