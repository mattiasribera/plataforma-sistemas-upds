import { Directive, ElementRef, effect, inject, input, untracked } from '@angular/core';
import { IdFila, debeResaltar } from '../core/resaltado';
import { ResaltadoService } from '../core/resaltado.service';
import { prefiereMenosMovimiento } from '../core/transiciones';

/**
 * Highlights a list row once after it was created or edited (`ResaltadoService.marcar`): a soft
 * accent background fading out (`.fila-resaltada`, ~1.2 s) and, if it is off-screen, a scroll that
 * brings it into view (instant under reduced motion, where the fade is also off).
 *
 * ```html
 * <tr appResaltar="vencimientos" [resaltarId]="v.id">
 * ```
 */
@Directive({ selector: '[appResaltar]' })
export class ResaltarDirective {
  readonly appResaltar = input.required<string>();
  readonly resaltarId = input<IdFila>();

  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly resaltado = inject(ResaltadoService);

  constructor() {
    effect(() => {
      const marca = this.resaltado.marca();
      const lista = this.appResaltar();
      const id = this.resaltarId();
      if (!debeResaltar(marca, lista, id, Date.now())) return;
      untracked(() => {
        this.resaltado.consumir();
        // After the row is laid out (it may have just been created by the reload)
        requestAnimationFrame(() => this.resaltar());
      });
    });
  }

  private resaltar(): void {
    const reducir = prefiereMenosMovimiento();
    this.el.scrollIntoView({ block: 'nearest', behavior: reducir ? 'auto' : 'smooth' });
    if (reducir) return;
    this.el.classList.remove('fila-resaltada');
    void this.el.offsetWidth;
    this.el.classList.add('fila-resaltada');
    this.el.addEventListener('animationend', () => this.el.classList.remove('fila-resaltada'), { once: true });
  }
}
