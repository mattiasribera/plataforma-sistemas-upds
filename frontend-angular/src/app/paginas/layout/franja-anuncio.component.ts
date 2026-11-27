import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { IconoComponent } from '../../compartido/icono.component';
import { AnuncioEquipoService } from '../../core/anuncio-equipo.service';

/** Characters that fit in about two lines of the strip on a phone */
const LARGO_FRANJA = 70;

/**
 * Team announcement strip under the top bar, on every page, until "Entendido". It sits
 * outside the scrolling content, so it stays in view while the user works below.
 */
@Component({
  selector: 'app-franja-anuncio',
  imports: [IconoComponent],
  host: { class: 'block' },
  template: `
    @if (servicio.pendiente() && servicio.anuncio(); as a) {
      <div class="entra-flotante mx-4 mt-2 flex items-start gap-3 rounded-tarjeta border border-atencion-punto/40 bg-atencion-fondo px-3.5 py-2.5 lg:mx-6 lg:items-center"
           role="status" aria-live="polite">
        <app-icono nombre="megafono" [tamano]="18" class="mt-0.5 shrink-0 text-atencion-texto lg:mt-0" />
        <p class="m-0 min-w-0 flex-1 text-[13.5px] text-texto">
          <span class="sr-only">Anuncio del equipo: </span>
          <span class="whitespace-pre-line" [class]="abierta() ? '' : 'line-clamp-2 lg:line-clamp-none'">{{ a.message }}</span>
          @if (largo() && !abierta()) {
            <button type="button" class="font-medium text-acento-texto underline lg:hidden" (click)="abierta.set(true)">Ver más</button>
          }
          @if (a.author || a.at) {
            <span class="mt-0.5 block text-xs text-texto-3 lg:mt-0 lg:ml-1.5 lg:inline">{{ a.author }}{{ a.author && a.at ? ' · ' : '' }}{{ a.at }}</span>
          }
        </p>
        <button type="button" class="btn-secundario btn-sm min-h-9 shrink-0" (click)="servicio.marcarVisto()">Entendido</button>
      </div>
    }
  `,
})
export class FranjaAnuncioComponent {
  protected readonly servicio = inject(AnuncioEquipoService);
  /** Shown whole after "Ver más"; a new announcement starts clamped again */
  protected readonly abierta = signal(false);
  /** Roughly more than two phone lines (~70 characters) or several paragraphs */
  protected readonly largo = computed(() => {
    const texto = this.servicio.anuncio()?.message ?? '';
    return texto.length > LARGO_FRANJA || texto.includes('\n');
  });
  private ultimo = '';

  constructor() {
    effect(() => {
      const texto = this.servicio.anuncio()?.message ?? '';
      if (texto !== this.ultimo) { this.ultimo = texto; untracked(() => this.abierta.set(false)); }
    });
  }
}
