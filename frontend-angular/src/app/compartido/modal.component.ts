import { Component, effect, ElementRef, input, OnDestroy, output, untracked, viewChild } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { IconoComponent } from './icono.component';

/** Elements Tab can reach */
const ENFOCABLES = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Open modals, oldest first (Escape and Tab only apply to the top one) */
const abiertos: ModalComponent[] = [];

/**
 * Ventana modal reutilizable. El contenido se proyecta con <ng-content>,
 * y los botones del pie con el atributo [pie]. En el celular ocupa toda la
 * pantalla, con el título fijo arriba y los botones fijos abajo.
 *
 * - On open, focus goes to the first field; Tab stays inside the modal and,
 *   on close, focus returns where it was. The page behind does not scroll.
 * - Closes with the ✕, Cancelar or Escape. A click outside does NOT close it
 *   (so nothing typed is lost), unless [cerrarConFondo]="true" (upstream 71acd49).
 */
@Component({
  selector: 'app-modal',
  imports: [IconoComponent, NgTemplateOutlet],
  // On the document: works even when the focus went to <body> (upstream 7accd4a)
  host: { '(document:keydown)': 'alTeclear($event)' },
  template: `
    <!-- One projection slot for both variants: Angular projects content only once -->
    <ng-template #contenido><ng-content /></ng-template>
    @if (abierto()) {
      <div class="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 backdrop-blur-[2px] sm:p-4"
           animate.enter="entra-fundido" animate.leave="sale-fundido" (mousedown)="alPulsarFondo($event)">
        @if (variante() === 'libre') {
          <div #cuadro class="relative m-auto w-full px-3 pt-16 pb-6 outline-none sm:px-0 sm:py-8" [class]="anchos[ancho()]"
               animate.enter="entra-caja" animate.leave="sale-caja" (mousedown)="$event.stopPropagation()"
               role="dialog" aria-modal="true" [attr.aria-label]="titulo()" tabindex="-1">
            <button type="button" class="btn-icono absolute top-3 right-3 rounded-full bg-superficie/90 shadow-md sm:top-0 sm:-right-14"
                    (click)="cerrar.emit()" aria-label="Cerrar"><app-icono nombre="cerrar" [tamano]="18" /></button>
            <div class="flex-1"><ng-container [ngTemplateOutlet]="contenido" /></div>
          </div>
        } @else {
        <div #cuadro class="tarjeta flex min-h-full w-full flex-col rounded-none border-0 shadow-xl outline-none sm:my-8 sm:min-h-0 sm:rounded-lg sm:border"
             [class]="anchos[ancho()]" animate.enter="entra-caja" animate.leave="sale-caja" (mousedown)="$event.stopPropagation()"
             role="dialog" aria-modal="true" [attr.aria-label]="titulo()" tabindex="-1">
          <div class="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-slate-200 bg-superficie px-4 py-3 sm:static sm:rounded-t-lg sm:px-5">
            <h2 class="min-w-0 truncate text-base font-semibold text-slate-800">{{ titulo() }}</h2>
            <button type="button" class="btn-icono" (click)="cerrar.emit()" aria-label="Cerrar"><app-icono nombre="cerrar" [tamano]="18" /></button>
          </div>
          <div class="flex-1 px-4 py-4 sm:px-5"><ng-container [ngTemplateOutlet]="contenido" /></div>
          <div class="sticky bottom-0 z-10 flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3 empty:hidden sm:static sm:rounded-b-lg sm:px-5">
            <ng-content select="[pie]" />
          </div>
        </div>
        }
      </div>
    }
  `,
})
export class ModalComponent implements OnDestroy {
  readonly abierto = input(false);
  readonly titulo = input('');
  readonly ancho = input<'sm' | 'md' | 'lg' | 'xl' | 'ticket'>('md');
  /** Close on a click outside (only for modals that show something, without a form) */
  readonly cerrarConFondo = input(false);
  /** 'libre': no card, title bar or footer, only a floating ✕ (content that draws its own paper, like the ticket) */
  readonly variante = input<'tarjeta' | 'libre'>('tarjeta');
  readonly cerrar = output<void>();

  protected readonly anchos: Record<string, string> = {
    sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl', xl: 'max-w-5xl', ticket: 'max-w-[440px] sm:max-w-[740px]',
  };

  private readonly cuadro = viewChild<ElementRef<HTMLElement>>('cuadro');
  /** Where the focus was before opening, to give it back on close */
  private focoAnterior: HTMLElement | null = null;

  constructor() {
    // On open: register, lock the page scroll and move the focus inside
    effect(() => {
      const elemento = this.cuadro()?.nativeElement;
      untracked(() => (elemento ? this.alAbrir(elemento) : this.alCerrar()));
    });
  }

  ngOnDestroy(): void {
    this.alCerrar();
  }

  private alAbrir(elemento: HTMLElement): void {
    if (abiertos.includes(this)) return;
    this.focoAnterior = document.activeElement as HTMLElement | null;
    abiertos.push(this);
    document.body.style.overflow = 'hidden';
    // First field of the content (not the ✕); otherwise the primary button or the box
    setTimeout(() => {
      const campo = elemento.querySelector<HTMLElement>('.flex-1 input:not([disabled]):not([type="hidden"]), .flex-1 select:not([disabled]), .flex-1 textarea:not([disabled])');
      (campo ?? elemento.querySelector<HTMLElement>('.btn-primario:not([disabled])') ?? elemento).focus({ preventScroll: true });
    });
  }

  private alCerrar(): void {
    const i = abiertos.indexOf(this);
    if (i === -1) return;
    abiertos.splice(i, 1);
    if (!abiertos.length) document.body.style.overflow = '';
    const anterior = this.focoAnterior;
    this.focoAnterior = null;
    if (anterior?.isConnected) setTimeout(() => anterior.focus({ preventScroll: true }));
  }

  /** Click outside the box: closes only when asked; otherwise the focus stays inside */
  protected alPulsarFondo(evento: MouseEvent): void {
    if (evento.target !== evento.currentTarget) return;
    if (this.cerrarConFondo()) this.cerrar.emit();
    else evento.preventDefault();
  }

  /** Escape closes the top one; Tab wraps around inside the modal */
  protected alTeclear(evento: KeyboardEvent): void {
    if (abiertos.at(-1) !== this || evento.defaultPrevented) return;
    if (evento.key === 'Escape') {
      // A confirmation on top closes first (it marks the key as used)
      if (document.querySelector('[role="alertdialog"]')) return;
      evento.preventDefault();
      this.cerrar.emit();
      return;
    }
    if (evento.key !== 'Tab') return;
    const elemento = this.cuadro()?.nativeElement;
    if (!elemento) return;
    const lista = [...elemento.querySelectorAll<HTMLElement>(ENFOCABLES)].filter((e) => e.offsetParent !== null);
    if (!lista.length) return;
    const primero = lista[0];
    const ultimo = lista[lista.length - 1];
    // If the focus ended up outside the modal, bring it back in
    if (!elemento.contains(document.activeElement)) {
      evento.preventDefault();
      (evento.shiftKey ? ultimo : primero).focus();
    } else if (evento.shiftKey && (document.activeElement === primero || document.activeElement === elemento)) {
      evento.preventDefault();
      ultimo.focus();
    } else if (!evento.shiftKey && document.activeElement === ultimo) {
      evento.preventDefault();
      primero.focus();
    }
  }
}
