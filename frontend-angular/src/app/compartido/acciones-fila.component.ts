import { Component, computed, input, output } from '@angular/core';
import { ConnectedPosition } from '@angular/cdk/overlay';
import { CdkMenu, CdkMenuItem, CdkMenuTrigger } from '@angular/cdk/menu';
import { AccionFila, repartirAcciones } from './acciones-fila';
import { IconoComponent } from './icono.component';

/** The menu opens under the "⋯" button, aligned to its right edge (or above when there is no room) */
const POSICIONES: ConnectedPosition[] = [
  { originX: 'end', originY: 'bottom', overlayX: 'end', overlayY: 'top', offsetY: 4 },
  { originX: 'end', originY: 'top', overlayX: 'end', overlayY: 'bottom', offsetY: -4 },
  { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: 4 },
];

/**
 * Row actions (presentational, DESIGN.md §9.9). The first visible action stays on
 * the row as a quiet link that turns into a button on row hover/focus; the rest
 * go to a "⋯" menu that appears on hover/focus (always on touch and phones).
 * Keyboard (CDK menu): Enter/Space/↓ open, arrows/Home/End move, Escape closes
 * and returns focus to "⋯". The row must be a `tr`, `li` or `.fila`.
 *
 * ```html
 * <app-acciones-fila [acciones]="v.archivado ? accArchivado : accActivo" [nombre]="v.nombre"
 *                    (elegir)="accion($event, v)" />
 * ```
 */
@Component({
  selector: 'app-acciones-fila',
  imports: [CdkMenuTrigger, CdkMenu, CdkMenuItem, IconoComponent],
  host: { class: 'flex items-center gap-1 whitespace-nowrap md:justify-end' },
  template: `
    @if (reparto().principal; as p) {
      <button type="button" class="accion-principal toque" [class.accion-principal-peligro]="p.peligro" [disabled]="!!p.deshabilitada" [attr.title]="p.titulo || null"
              [attr.aria-label]="nombre() ? p.texto + ': ' + nombre() : null" (click)="elegir.emit(p.clave)">
        @if (p.icono) { <app-icono [nombre]="p.icono" [tamano]="16" /> }
        {{ p.texto }}
      </button>
    }
    @if (reparto().menu.length) {
      <button type="button" class="accion-mas btn-icono" [cdkMenuTriggerFor]="menu" [cdkMenuPosition]="posiciones"
              [attr.aria-label]="nombre() ? 'Más acciones para ' + nombre() : 'Más acciones'" title="Más acciones">
        <app-icono nombre="masAcciones" [tamano]="18" />
      </button>
      <ng-template #menu>
        <div cdkMenu class="menu-flotante">
          @for (a of reparto().menu; track a.clave) {
            <button cdkMenuItem type="button" class="item-menu toque" [class.item-menu-peligro]="a.peligro"
                    [cdkMenuItemDisabled]="!!a.deshabilitada" [attr.title]="a.titulo || null" (cdkMenuItemTriggered)="elegir.emit(a.clave)">
              @if (a.icono) { <app-icono [nombre]="a.icono" [tamano]="16" /> }
              {{ a.texto }}
            </button>
          }
        </div>
      </ng-template>
    }
  `,
})
export class AccionesFilaComponent {
  /** Actions in order: the first visible one is the primary */
  readonly acciones = input.required<readonly AccionFila[]>();
  /** Name of the row's item, completes the accessible names ("Más acciones para …") */
  readonly nombre = input('');
  /** Key of the chosen action */
  readonly elegir = output<string>();

  protected readonly reparto = computed(() => repartirAcciones(this.acciones()));
  protected readonly posiciones = POSICIONES;
}
