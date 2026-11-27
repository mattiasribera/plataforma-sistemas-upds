import { Component, input, output } from '@angular/core';
import { IconoComponent } from './icono.component';

/**
 * A data region that could not load: what happened, in plain words, and a way to try again.
 * Use it instead of the empty state when the load failed (`faseCarga()` returns 'error'), so a
 * network problem never reads as "there is nothing here". `mensaje` comes from the API error
 * (api.service turns it into readable text).
 *
 * ```html
 * <app-estado-error [mensaje]="error()" [ocupado]="cargando()" (reintentar)="cargar()" />
 * ```
 */
@Component({
  selector: 'app-estado-error',
  imports: [IconoComponent],
  host: { class: 'block' },
  template: `
    <div class="tarjeta flex flex-col items-center gap-2 border-critico-punto/40 bg-critico-fondo px-6 py-8 text-center" role="alert">
      <span class="flex h-12 w-12 items-center justify-center rounded-full bg-superficie text-critico-texto" aria-hidden="true">
        <app-icono nombre="alerta" [tamano]="24" />
      </span>
      <p class="font-semibold text-critico-texto">{{ titulo() }}</p>
      @if (mensaje()) {
        <p class="max-w-md text-sm text-critico-texto">{{ mensaje() }}</p>
      }
      <button type="button" class="btn-secundario mt-2 min-h-11" [disabled]="ocupado()" (click)="reintentar.emit()">
        <app-icono nombre="restaurar" [tamano]="16" />
        {{ ocupado() ? 'Reintentando…' : 'Reintentar' }}
      </button>
    </div>
  `,
})
export class EstadoErrorComponent {
  readonly titulo = input('No se pudieron cargar los datos');
  /** Detail of what failed; omit for the title alone */
  readonly mensaje = input<string | null>('');
  /** A retry is running: the button is disabled */
  readonly ocupado = input(false);
  readonly reintentar = output<void>();
}
