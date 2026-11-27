import { Directive, ElementRef, Injector, OnDestroy, ComponentRef, inject, input, signal } from '@angular/core';
import { ComponentPortal } from '@angular/cdk/portal';
import { OverlayRef, createCloseScrollStrategy, createFlexibleConnectedPositionStrategy, createOverlayRef } from '@angular/cdk/overlay';
import { Subscription } from 'rxjs';
import { PermisosService } from '../core/permisos.service';
import { ESPERA_APERTURA_MS, ESPERA_CIERRE_MS, TipoFicha, abrePorToque, idFichaValido, puedeVerFicha } from './ficha';
import { FichaFlotanteComponent } from './ficha-flotante.component';

let siguienteId = 0;

/**
 * Hover card on a name: `<span appFicha="laboratorio" [fichaId]="lab.id" fichaNombre="LAB-04">LAB-04</span>`.
 * Mouse: opens after 300 ms of hover and stays while the pointer is on the name or the card.
 * Keyboard: opens when the name gets focus without a press (non-focusable hosts get `tabindex=0`);
 * ↓ or Enter moves into the card's link; Escape or Tab inside the card closes it and returns
 * focus to the name. Touch/pen: a tap opens it and does not follow the host's link or click.
 * Kinds and the modules they need live in `ficha.ts`; without them the card shows only the name.
 */
@Directive({
  selector: '[appFicha]',
  host: {
    class: 'ficha-disparador',
    '[attr.aria-describedby]': 'abierta() ? idFicha : null',
    '(pointerenter)': 'alEntrar($event)',
    '(pointerleave)': 'programarCierre()',
    '(focusin)': 'alEnfocar()',
    '(focusout)': 'alDesenfocar($event)',
    '(keydown)': 'alTeclear($event)',
  },
})
export class FichaDirective implements OnDestroy {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly permisos = inject(PermisosService);

  readonly appFicha = input.required<TipoFicha>();
  readonly fichaId = input<string | number | null | undefined>(null);
  readonly fichaNombre = input('');

  protected readonly abierta = signal(false);
  protected readonly idFicha = `ficha-flotante-${++siguienteId}`;
  /** Links and buttons are focusable already; plain text gets a tab stop (set once in the constructor) */
  private readonly textoPlano = !this.host.nativeElement.matches('a[href], button, input, select, textarea, [tabindex]');

  private overlay: OverlayRef | null = null;
  private tarjeta: ComponentRef<FichaFlotanteComponent> | null = null;
  private subs: { unsubscribe(): void }[] = [];
  private temporizador: ReturnType<typeof setTimeout> | null = null;
  private ultimoPuntero = '';
  private presionadoEn = 0;
  private sinReabrir = false;

  constructor() {
    const el = this.host.nativeElement;
    if (this.textoPlano) el.setAttribute('tabindex', '0');
    // Capture phase on the target runs before the host's own click handlers (routerLink, row clicks)
    el.addEventListener('pointerdown', this.alPresionar, true);
    el.addEventListener('click', this.alClic, true);
  }

  ngOnDestroy(): void {
    const el = this.host.nativeElement;
    el.removeEventListener('pointerdown', this.alPresionar, true);
    el.removeEventListener('click', this.alClic, true);
    this.cerrar();
  }

  protected alEntrar(e: PointerEvent): void {
    if (e.pointerType !== 'mouse') return;
    this.limpiarTemporizador();
    if (this.abierta()) return;
    this.temporizador = setTimeout(() => this.abrir(), ESPERA_APERTURA_MS);
  }

  protected programarCierre(): void {
    this.limpiarTemporizador();
    if (!this.abierta()) return;
    this.temporizador = setTimeout(() => this.cerrar(), ESPERA_CIERRE_MS);
  }

  protected alEnfocar(): void {
    if (this.sinReabrir) { this.sinReabrir = false; return; }
    // Focus that follows a press on the name is not keyboard focus (touch opens on click instead)
    if (Date.now() - this.presionadoEn > 600) this.abrir();
  }

  protected alDesenfocar(e: FocusEvent): void {
    const destino = e.relatedTarget as Node | null;
    if (destino && this.overlay?.overlayElement.contains(destino)) return;
    if (this.ultimoPuntero !== 'mouse' || !this.host.nativeElement.matches(':hover')) this.cerrar();
  }

  protected alTeclear(e: KeyboardEvent): void {
    if (e.key === 'Escape' && this.abierta()) {
      e.preventDefault();
      this.cerrar();
    } else if ((e.key === 'ArrowDown' || (e.key === 'Enter' && this.textoPlano)) && this.abierta()) {
      if (this.tarjeta?.instance.enfocarEnlace()) e.preventDefault();
    }
  }

  private readonly alPresionar = (e: PointerEvent): void => {
    this.ultimoPuntero = e.pointerType;
    this.presionadoEn = Date.now();
  };

  private readonly alClic = (e: MouseEvent): void => {
    if (!abrePorToque(this.ultimoPuntero)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!this.abierta()) this.abrir();
  };

  private abrir(): void {
    this.limpiarTemporizador();
    if (this.abierta() || !idFichaValido(this.fichaId())) return;
    const origen = this.host.nativeElement;
    const posicion = createFlexibleConnectedPositionStrategy(this.injector, origen)
      .withPositions([
        { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: 6 },
        { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom', offsetY: -6 },
        { originX: 'end', originY: 'bottom', overlayX: 'end', overlayY: 'top', offsetY: 6 },
        { originX: 'end', originY: 'top', overlayX: 'end', overlayY: 'bottom', offsetY: -6 },
      ])
      .withPush(true)
      .withViewportMargin(8);
    this.overlay = createOverlayRef(this.injector, {
      positionStrategy: posicion,
      scrollStrategy: createCloseScrollStrategy(this.injector),
    });
    this.tarjeta = this.overlay.attach(new ComponentPortal(FichaFlotanteComponent, null, this.injector));
    const t = this.tarjeta;
    t.setInput('tipo', this.appFicha());
    t.setInput('fichaId', this.fichaId());
    t.setInput('nombre', this.fichaNombre() || origen.textContent?.trim() || '');
    t.setInput('permitido', puedeVerFicha(this.appFicha(), (m) => this.permisos.puedeVer(m)));
    t.setInput('idFicha', this.idFicha);
    this.subs = [
      t.instance.entrar.subscribe(() => this.limpiarTemporizador()),
      t.instance.salir.subscribe(() => this.programarCierre()),
      t.instance.cerrar.subscribe(() => this.cerrar()),
      t.instance.escapar.subscribe(() => this.cerrarYVolver()),
      this.overlay.outsidePointerEvents().subscribe((e) => {
        if (!origen.contains(e.target as Node)) this.cerrar();
      }),
      this.overlay.detachments().subscribe(() => this.cerrar()),
    ];
    this.abierta.set(true);
  }

  private cerrarYVolver(): void {
    this.cerrar();
    this.sinReabrir = true;
    this.host.nativeElement.focus();
  }

  private cerrar(): void {
    this.limpiarTemporizador();
    if (!this.overlay) return;
    const ref = this.overlay;
    this.overlay = null;
    this.tarjeta = null;
    this.subs.forEach((s) => s.unsubscribe());
    this.subs = [];
    ref.dispose();
    this.abierta.set(false);
  }

  private limpiarTemporizador(): void {
    if (this.temporizador) clearTimeout(this.temporizador);
    this.temporizador = null;
  }
}
