import { Directive, ElementRef, effect, inject, input, untracked } from '@angular/core';
import { prefiereMenosMovimiento } from '../core/transiciones';
import { ModoSenal, debeSenalar } from './senal';

/**
 * Plays a one-off CSS animation class when live data changes the way `senalModo` says
 * (`sube`: a count went up; `empeora`: a semáforo got worse). Never on the first known value,
 * never when a refresh brings the same value, never under reduced motion.
 *
 * ```html
 * <button [appSenal]="s.semaforo" senalModo="empeora" [senalClase]="s.semaforo === 'rojo' ? 'destello-critico' : 'destello-atencion'">
 * ```
 */
@Directive({ selector: '[appSenal]' })
export class SenalDirective {
  readonly appSenal = input<string | number | null | undefined>();
  readonly senalModo = input<ModoSenal>('sube');
  readonly senalClase = input.required<string>();

  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private anterior: string | number | null | undefined = undefined;

  constructor() {
    effect(() => {
      const valor = this.appSenal();
      untracked(() => {
        const disparar = debeSenalar(this.anterior, valor, this.senalModo());
        this.anterior = valor;
        if (disparar && !prefiereMenosMovimiento()) this.reproducir(this.senalClase());
      });
    });
  }

  private reproducir(clase: string): void {
    this.el.classList.remove(clase);
    void this.el.offsetWidth;
    this.el.classList.add(clase);
    this.el.addEventListener('animationend', () => this.el.classList.remove(clase), { once: true });
  }
}
