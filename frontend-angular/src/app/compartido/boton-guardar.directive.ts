import { Directive, ElementRef, Renderer2, afterNextRender, effect, inject, input } from '@angular/core';
import { EstadoBoton, siguienteEstado } from './guardado';

/** One polite live region for the whole app, created before its first message */
let regionViva: HTMLElement | null = null;
function anunciar(texto: string): void {
  if (!regionViva) return;
  regionViva.textContent = '';
  setTimeout(() => regionViva && (regionViva.textContent = texto), 50);
}
function asegurarRegionViva(): void {
  if (regionViva || typeof document === 'undefined') return;
  regionViva = document.createElement('div');
  regionViva.className = 'sr-only';
  regionViva.setAttribute('role', 'status');
  regionViva.setAttribute('aria-live', 'polite');
  document.body.appendChild(regionViva);
}

/**
 * Busy and saved states of a form's primary button (DESIGN.md §4 "Motion"): while
 * `[appBotonGuardar]` is true a spinner covers the label; while `[guardado]` is true
 * "✓ Guardado" covers it and is announced politely. The overlay inherits the button's
 * background, colour and radius, so the button keeps its size. Pair with `confirmarGuardado()`.
 *
 * ```html
 * <button class="btn-primario" [disabled]="guardando()" [appBotonGuardar]="guardando()" [guardado]="guardado()">Guardar</button>
 * ```
 */
@Directive({ selector: 'button[appBotonGuardar]', host: { class: 'boton-con-estado' } })
export class BotonGuardarDirective {
  readonly appBotonGuardar = input(false);
  readonly guardado = input(false);
  readonly textoGuardado = input('Guardado');

  private readonly boton = inject<ElementRef<HTMLButtonElement>>(ElementRef).nativeElement;
  private readonly renderer = inject(Renderer2);
  private capa: HTMLElement | null = null;
  private estado: EstadoBoton = null;
  /** Width that fits "✓ Guardado", reserved from the first render so the button never grows */
  private reservado = 0;

  constructor() {
    asegurarRegionViva();
    afterNextRender(() => this.reservarAncho());
    effect(() => {
      const estado = siguienteEstado(this.estado, this.appBotonGuardar(), this.guardado());
      if (estado !== this.estado) this.pintar(estado);
    });
  }

  private pintar(estado: EstadoBoton): void {
    // Busy/saved: the button keeps its current width even if its label changes meanwhile
    if (estado && !this.estado) this.fijarAncho(Math.max(this.reservado, this.boton.offsetWidth));
    if (!estado) this.fijarAncho(this.reservado);
    this.estado = estado;
    if (this.capa) {
      this.renderer.removeChild(this.boton, this.capa);
      this.capa = null;
    }
    this.renderer.setAttribute(this.boton, 'aria-busy', String(estado === 'guardando'));
    if (!estado) return;
    const capa: HTMLElement = this.renderer.createElement('span');
    this.renderer.addClass(capa, 'capa-boton');
    this.renderer.setAttribute(capa, 'aria-hidden', 'true');
    if (estado === 'guardando') {
      this.renderer.addClass(capa, 'capa-boton-ocupado');
    } else {
      this.renderer.addClass(capa, 'capa-boton-guardado');
      capa.textContent = this.textoGuardado();
      anunciar(this.textoGuardado());
    }
    this.renderer.appendChild(this.boton, capa);
    this.capa = capa;
  }

  private reservarAncho(): void {
    if (!this.boton.offsetWidth) return;
    const prueba: HTMLElement = this.renderer.createElement('span');
    prueba.className = 'capa-boton capa-boton-guardado';
    prueba.textContent = this.textoGuardado();
    prueba.style.cssText = 'visibility:hidden;right:auto;width:max-content;animation:none';
    this.renderer.appendChild(this.boton, prueba);
    const necesario = Math.ceil(prueba.offsetWidth) + 24;
    this.renderer.removeChild(this.boton, prueba);
    this.reservado = necesario > this.boton.offsetWidth ? necesario : 0;
    if (!this.estado) this.fijarAncho(this.reservado);
  }

  private fijarAncho(px: number): void {
    if (px) this.renderer.setStyle(this.boton, 'min-width', `${px}px`);
    else this.renderer.removeStyle(this.boton, 'min-width');
  }
}
