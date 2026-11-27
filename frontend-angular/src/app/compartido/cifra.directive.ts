import { DestroyRef, Directive, ElementRef, effect, inject, input, untracked } from '@angular/core';
import { prefiereMenosMovimiento } from '../core/transiciones';
import { DURACION_CIFRA_MS, cifraEn, debeAnimarCifra, decimalesDe, leerCifra, textoCifra } from './cifra';

/**
 * Shows a figure and, when it changes to another number, counts from the previous one to it
 * (~400 ms ease-out). The first value, words and reduced motion are written as they are. The host
 * owns no other content; add `tabular-nums` so the width does not jump while counting.
 *
 * ```html
 * <span class="tabular-nums" [appCifra]="total()"></span>
 * ```
 */
@Directive({ selector: '[appCifra]' })
export class CifraDirective {
  readonly appCifra = input<string | number | null | undefined>();

  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private anterior: number | null = null;
  private cuadro = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => cancelAnimationFrame(this.cuadro));
    effect(() => {
      const valor = this.appCifra();
      untracked(() => this.mostrar(valor));
    });
  }

  private mostrar(valor: string | number | null | undefined): void {
    cancelAnimationFrame(this.cuadro);
    const nuevo = leerCifra(valor);
    const desde = this.anterior;
    this.anterior = nuevo;
    if (nuevo === null || desde === null || !debeAnimarCifra(desde, nuevo, prefiereMenosMovimiento())) {
      this.el.textContent = valor === null || valor === undefined ? '' : String(valor);
      return;
    }
    const decimales = decimalesDe(valor as string | number);
    const inicio = performance.now();
    const paso = (ahora: number) => {
      const t = (ahora - inicio) / DURACION_CIFRA_MS;
      this.el.textContent = t >= 1 ? String(valor) : textoCifra(cifraEn(desde, nuevo, t, decimales), decimales);
      if (t < 1) this.cuadro = requestAnimationFrame(paso);
    };
    this.cuadro = requestAnimationFrame(paso);
  }
}
