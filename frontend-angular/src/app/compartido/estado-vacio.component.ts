import { Component, computed, input, output } from '@angular/core';
import { IconoComponent } from './icono.component';

/**
 * Kind of empty list:
 * - `sin-datos`: nothing has been registered yet (offer the create action)
 * - `sin-resultados`: there is data, but the filters hide all of it (offer "Limpiar filtros")
 */
export type VarianteVacio = 'sin-datos' | 'sin-resultados';

/**
 * Empty state for lists and tables (presentational, DESIGN.md §9.3): icon,
 * title, hint and one optional action. Based on the OpenDesign handoff
 * `upds-prueba-de-entorno`. Add `class="tarjeta"` when it stands alone; inside
 * a table render it in one `td[colspan]`.
 *
 * ```html
 * <app-estado-vacio class="tarjeta" titulo="No hay atenciones registradas" accion="Registrar atención" (accionar)="nueva()" />
 * <app-estado-vacio class="tarjeta" variante="sin-resultados" titulo="Ninguna atención coincide con los filtros"
 *                   accion="Limpiar filtros" (accionar)="limpiar()" />
 * ```
 */
@Component({
  selector: 'app-estado-vacio',
  imports: [IconoComponent],
  host: { class: 'block' },
  template: `
    <div class="flex flex-col items-center gap-2 px-6 py-10 text-center" [attr.role]="accion() ? null : 'status'">
      <span class="flex h-14 w-14 items-center justify-center rounded-full bg-superficie-3 text-texto-2" aria-hidden="true">
        <app-icono [nombre]="iconoFinal()" [tamano]="28" />
      </span>
      <p class="font-semibold text-texto">{{ titulo() }}</p>
      @if (descripcion()) {
        <p class="max-w-sm text-sm text-texto-2">{{ descripcion() }}</p>
      }
      @if (accion()) {
        <button type="button" class="mt-2 min-h-11" [class]="accionPrimaria() ? 'btn-primario' : 'btn-secundario'" (click)="accionar.emit()">
          @if (variante() === 'sin-resultados') { <app-icono nombre="restaurar" [tamano]="16" /> }
          {{ accion() }}
        </button>
      }
    </div>
  `,
})
export class EstadoVacioComponent {
  readonly titulo = input.required<string>();
  /** What the user can do about it; omit for a bare message */
  readonly descripcion = input('');
  readonly variante = input<VarianteVacio>('sin-datos');
  /** `ICONOS` key; by default `registros` for "sin datos" and `buscar` for "sin resultados" */
  readonly icono = input('');
  /** Button label; no button when empty */
  readonly accion = input('');
  /** Solid button: only when the empty state carries the page's single main action */
  readonly accionPrimaria = input(false);
  readonly accionar = output<void>();

  protected readonly iconoFinal = computed(() => this.icono() || (this.variante() === 'sin-resultados' ? 'buscar' : 'registros'));
}
