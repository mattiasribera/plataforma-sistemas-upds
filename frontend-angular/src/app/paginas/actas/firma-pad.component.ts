import { afterNextRender, Component, computed, DestroyRef, ElementRef, inject, signal, viewChild } from '@angular/core';
import { IconoComponent } from '../../compartido/icono.component';
import { firmaVacia, limitesTrazos, Punto, Trazo } from './actas';

/** Exported image: 2 px per CSS pixel, cropped to the strokes with this margin */
const ESCALA_EXPORTACION = 2;
const MARGEN = 8;
const GROSOR = 2.4;

function token(nombre: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(nombre).trim();
}

/**
 * Signature pad (presentational): draw with a finger, a pen or the mouse (pointer events,
 * `touch-action: none` so the page does not scroll while signing). Undo the last stroke or clear.
 * The pad is "paper" (`--color-papel`) in both themes and the ink is `--color-tinta`, so what is
 * drawn is what prints. `exportar()` gives a PNG cropped to the strokes, on a transparent background.
 */
@Component({
  selector: 'app-firma-pad',
  imports: [IconoComponent],
  template: `
    <div class="rounded-lg border border-borde-fuerte bg-papel">
      <canvas #lienzo class="block h-44 w-full cursor-crosshair touch-none rounded-lg" role="img"
              aria-label="Área para firmar con el dedo, un lápiz o el mouse"
              (pointerdown)="empezar($event)" (pointermove)="mover($event)" (pointerup)="terminar($event)"
              (pointercancel)="terminar($event)" (pointerleave)="terminar($event)"></canvas>
    </div>
    <div class="mt-2 flex flex-wrap items-center justify-between gap-2">
      <p class="text-xs text-texto-3">{{ vacia() ? 'Firma dentro del recuadro.' : 'Puedes deshacer el último trazo o limpiar.' }}</p>
      <div class="flex gap-2">
        <button type="button" class="btn-secundario btn-sm" [disabled]="vacia()" (click)="deshacer()">
          <app-icono nombre="deshacer" [tamano]="15" /> Deshacer
        </button>
        <button type="button" class="btn-secundario btn-sm" [disabled]="vacia()" (click)="limpiar()">
          <app-icono nombre="borrar" [tamano]="15" /> Limpiar
        </button>
      </div>
    </div>
  `,
})
export class FirmaPadComponent {
  private readonly lienzo = viewChild.required<ElementRef<HTMLCanvasElement>>('lienzo');
  private readonly trazos = signal<Trazo[]>([]);
  private actual: Trazo | null = null;
  protected readonly vacia = computed(() => firmaVacia(this.trazos()));

  constructor() {
    const destruir = inject(DestroyRef);
    afterNextRender(() => {
      const canvas = this.lienzo().nativeElement;
      const observador = new ResizeObserver(() => this.redibujar());
      observador.observe(canvas);
      destruir.onDestroy(() => observador.disconnect());
      this.redibujar();
    });
  }

  private punto(e: PointerEvent): Punto {
    const r = this.lienzo().nativeElement.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  protected empezar(e: PointerEvent): void {
    e.preventDefault();
    this.lienzo().nativeElement.setPointerCapture(e.pointerId);
    this.actual = [this.punto(e)];
    this.trazos.update((t) => [...t, this.actual!]);
    this.redibujar();
  }

  protected mover(e: PointerEvent): void {
    if (!this.actual) return;
    e.preventDefault();
    this.actual.push(this.punto(e));
    this.redibujar();
  }

  protected terminar(e: PointerEvent): void {
    if (!this.actual) return;
    this.actual = null;
    if (this.lienzo().nativeElement.hasPointerCapture(e.pointerId)) this.lienzo().nativeElement.releasePointerCapture(e.pointerId);
    this.trazos.update((t) => [...t]);
  }

  deshacer(): void {
    this.trazos.update((t) => t.slice(0, -1));
    this.redibujar();
  }

  limpiar(): void {
    this.trazos.set([]);
    this.redibujar();
  }

  estaVacia(): boolean {
    return this.vacia();
  }

  /** PNG of the signature cropped to the strokes (null when nothing was drawn) */
  exportar(): Promise<Blob | null> {
    const caja = limitesTrazos(this.trazos(), MARGEN);
    if (!caja || firmaVacia(this.trazos())) return Promise.resolve(null);
    const salida = document.createElement('canvas');
    salida.width = Math.ceil(caja.ancho * ESCALA_EXPORTACION);
    salida.height = Math.ceil(caja.alto * ESCALA_EXPORTACION);
    const ctx = salida.getContext('2d')!;
    ctx.scale(ESCALA_EXPORTACION, ESCALA_EXPORTACION);
    ctx.translate(-caja.x, -caja.y);
    this.pintar(ctx);
    return new Promise((resolver) => salida.toBlob((b) => resolver(b), 'image/png'));
  }

  private redibujar(): void {
    const canvas = this.lienzo().nativeElement;
    const ratio = window.devicePixelRatio || 1;
    const ancho = canvas.clientWidth;
    const alto = canvas.clientHeight;
    if (canvas.width !== Math.round(ancho * ratio) || canvas.height !== Math.round(alto * ratio)) {
      canvas.width = Math.round(ancho * ratio);
      canvas.height = Math.round(alto * ratio);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, ancho, alto);
    this.pintar(ctx);
  }

  private pintar(ctx: CanvasRenderingContext2D): void {
    ctx.strokeStyle = token('--color-tinta');
    ctx.fillStyle = token('--color-tinta');
    ctx.lineWidth = GROSOR;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const trazo of this.trazos()) {
      if (trazo.length === 1) {
        ctx.beginPath();
        ctx.arc(trazo[0].x, trazo[0].y, GROSOR / 2, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      ctx.beginPath();
      trazo.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.stroke();
    }
  }
}
