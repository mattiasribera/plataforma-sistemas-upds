import { Component, computed, DestroyRef, inject, input, OnInit, signal } from '@angular/core';

/**
 * Shape of the placeholder:
 * - `filas`: list rows (avatar-sized dot + two text lines)
 * - `tarjetas`: a grid of cards
 * - `tabla`: table rows with columns
 */
export type FormaEsqueleto = 'filas' | 'tarjetas' | 'tabla';

/**
 * Loading placeholder shaped like the content that is coming, so nothing jumps when it arrives.
 * Screen readers hear the label at once; the grey blocks only appear after `retardo` ms, so a
 * fast load never flickers. Pair it with `faseCarga()` (estado-carga.ts).
 *
 * ```html
 * <app-esqueleto forma="tabla" [cantidad]="6" etiqueta="Cargando inventario…" />
 * ```
 */
@Component({
  selector: 'app-esqueleto',
  host: { class: 'block' },
  template: `
    <div role="status" aria-busy="true" aria-live="polite">
      <span class="sr-only">{{ etiqueta() }}</span>
      @if (visible()) {
        <div aria-hidden="true" [class]="forma() === 'tarjetas' ? 'grid gap-3 sm:grid-cols-2 lg:grid-cols-3' : 'tarjeta divide-y divide-borde'">
          @for (i of piezas(); track i) {
            @switch (forma()) {
              @case ('tarjetas') {
                <div data-pieza="tarjetas" class="tarjeta space-y-3 p-4">
                  <div class="esqueleto h-4 w-1/2"></div>
                  <div class="esqueleto h-8 w-1/3"></div>
                  <div class="esqueleto h-3 w-3/4"></div>
                </div>
              }
              @case ('tabla') {
                <div data-pieza="tabla" class="flex items-center gap-4 px-4 py-3">
                  <div class="esqueleto h-4 w-1/4"></div>
                  <div class="esqueleto h-4 flex-1"></div>
                  <div class="esqueleto hidden h-4 w-1/6 sm:block"></div>
                  <div class="esqueleto hidden h-4 w-1/6 md:block"></div>
                </div>
              }
              @default {
                <div data-pieza="filas" class="flex items-center gap-3 px-4 py-3">
                  <div class="esqueleto h-9 w-9 shrink-0 rounded-full"></div>
                  <div class="flex-1 space-y-2">
                    <div class="esqueleto h-4 w-2/5"></div>
                    <div class="esqueleto h-3 w-3/5"></div>
                  </div>
                </div>
              }
            }
          }
        </div>
      }
    </div>
  `,
})
export class EsqueletoComponent implements OnInit {
  readonly forma = input<FormaEsqueleto>('filas');
  readonly cantidad = input(3);
  /** Milliseconds before the blocks appear (anti-flicker) */
  readonly retardo = input(200);
  /** What screen readers announce */
  readonly etiqueta = input('Cargando…');

  protected readonly visible = signal(false);
  protected readonly piezas = computed(() => Array.from({ length: Math.max(1, this.cantidad()) }, (_, i) => i));
  private readonly destroyRef = inject(DestroyRef);

  ngOnInit(): void {
    const t = setTimeout(() => this.visible.set(true), Math.max(0, this.retardo()));
    this.destroyRef.onDestroy(() => clearTimeout(t));
  }
}
