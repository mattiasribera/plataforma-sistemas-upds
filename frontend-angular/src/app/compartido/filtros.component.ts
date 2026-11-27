import { Component, DestroyRef, effect, inject, input, output, Signal, signal, untracked } from '@angular/core';
import { IconoComponent } from './icono.component';

let siguienteId = 0;

/**
 * Copy of a text signal that only follows the source after `ms` without
 * changes: text filters apply while typing without filtering on every key.
 * Call it in a field initializer (it needs an injection context).
 */
export function senalDiferida(fuente: Signal<string>, ms = 300): Signal<string> {
  const diferida = signal(untracked(fuente));
  let espera: ReturnType<typeof setTimeout> | undefined;
  effect(() => {
    const valor = fuente();
    clearTimeout(espera);
    // Clearing the field applies at once; typing waits for a pause
    if (!valor) diferida.set(valor);
    else espera = setTimeout(() => diferida.set(valor), ms);
  });
  inject(DestroyRef).onDestroy(() => clearTimeout(espera));
  return diferida.asReadonly();
}

/**
 * Filter bar (presentational, DESIGN.md §9.4). The page projects its fields
 * (`div > label.etiqueta + .campo`) and applies every change at once: there is
 * no "Filtrar" button. On phones the fields fold behind "Filtros (n)"; from
 * `sm` they are always visible. "Limpiar filtros" emits `limpiar`.
 */
@Component({
  selector: 'app-filtros',
  imports: [IconoComponent],
  host: { class: 'mb-3 block' },
  template: `
    <button type="button" class="btn-secundario min-h-11 w-full justify-between sm:hidden"
            [attr.aria-expanded]="abierto()" [attr.aria-controls]="idPanel" (click)="abierto.set(!abierto())">
      <span class="flex items-center gap-2">
        Filtros
        @if (activos()) { <span class="chip bg-acento-suave text-acento-texto">{{ activos() }}</span> }
      </span>
      <app-icono [nombre]="abierto() ? 'arriba' : 'abajo'" [tamano]="16" />
    </button>
    <div [id]="idPanel" role="group" [attr.aria-label]="etiqueta()"
         class="tarjeta mt-2 p-3 sm:mt-0 sm:block" [class.hidden]="!abierto()">
      <div class="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <ng-content />
      </div>
      <div class="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-borde pt-2">
        <p class="text-xs text-texto-2" aria-live="polite">
          {{ activos() ? (activos() === 1 ? '1 filtro activo' : activos() + ' filtros activos') : 'Sin filtros' }}
        </p>
        <button type="button" class="btn-fantasma min-h-11" [disabled]="!activos()" (click)="limpiar.emit()">
          <app-icono nombre="restaurar" [tamano]="16" /> Limpiar filtros
        </button>
      </div>
    </div>
  `,
})
export class FiltrosComponent {
  /** How many filters are applied (shown on the phone toggle) */
  readonly activos = input(0);
  /** Accessible name of the group */
  readonly etiqueta = input('Filtros');
  /** Open on phones when the page loads */
  readonly abiertoInicial = input(false);
  readonly limpiar = output<void>();

  protected readonly idPanel = `filtros-${++siguienteId}`;
  protected readonly abierto = signal(false);

  constructor() {
    effect(() => {
      const inicial = this.abiertoInicial();
      untracked(() => this.abierto.set(inicial));
    });
  }
}
