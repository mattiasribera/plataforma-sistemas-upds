import { Component, DestroyRef, inject, signal } from '@angular/core';
import { DEMO_BUILD } from '../core/demo';
import { IconoComponent } from './icono.component';

/**
 * Portfolio demo build: "Despertando la demo…" notice with an estimated countdown
 * (`DEMO_BUILD.cuentaRegresivaS`, one tick per second, "Ya casi está…" at 0). The countdown starts
 * when the notice appears and stops when it goes away. Shown by the login and, before the first
 * page renders, by the app shell.
 */
@Component({
  selector: 'app-aviso-despertar',
  imports: [IconoComponent],
  template: `
    <p data-despertando class="flex gap-2 rounded-control bg-acento-suave px-3 py-2 text-left text-xs text-acento-texto" role="status">
      <app-icono nombre="info" [tamano]="16" class="mt-px shrink-0" />
      <span>Despertando la demo… El servidor gratuito se apaga cuando nadie lo usa y tarda hasta un minuto en arrancar.
        <b data-cuenta-regresiva class="block font-semibold">{{ segundosRestantes() > 0 ? 'Tiempo estimado: ' + segundosRestantes() + ' s' : 'Ya casi está…' }}</b></span>
    </p>
  `,
})
export class AvisoDespertarComponent {
  /** Estimated seconds left; 0 means "almost ready" */
  protected readonly segundosRestantes = signal(inject(DEMO_BUILD).cuentaRegresivaS);

  constructor() {
    const reloj = setInterval(() => {
      const quedan = this.segundosRestantes() - 1;
      this.segundosRestantes.set(Math.max(quedan, 0));
      if (quedan <= 0) clearInterval(reloj);
    }, 1000);
    inject(DestroyRef).onDestroy(() => clearInterval(reloj));
  }
}
