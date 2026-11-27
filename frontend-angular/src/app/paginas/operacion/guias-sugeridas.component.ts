import { Component, DestroyRef, effect, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconoComponent } from '../../compartido/icono.component';
import { CategoriaGuia, Guia, GuiaSugerida, GuiasService } from '../../core/guias.service';
import { GuiaDetalleComponent } from './guia-detalle.component';

/** Shown at most; the rest are one tap away in /guias */
const MAX_SUGERIDAS = 4;

/**
 * Guides suggested where the problem is being handled (lab attention form, escalation dialog,
 * ficha de PC, Soporte Resolver and Nueva atención), ranked by the API: shared fallas first,
 * then the lab tipo or the Soporte categoría, then text. A guide opens inline, so it also works
 * inside a modal; nothing shows when there is no match. With `seleccionable` each guide offers
 * "Apliqué esta guía" and `seleccionar` emits the chosen id (or null to clear it); the chosen one
 * is a pressed `.btn-alternar` toggle (accent tint + check), never a filled or greyed button.
 */
@Component({
  selector: 'app-guias-sugeridas',
  imports: [RouterLink, IconoComponent, GuiaDetalleComponent],
  host: { class: 'block' },
  template: `
    @if (guias().length) {
      <section class="rounded-lg border border-marca-100 bg-marca-50/60 p-3" [attr.aria-label]="titulo()">
        <p class="mb-2 flex items-center gap-1.5 text-sm font-semibold text-marca-700">
          <app-icono nombre="guia" [tamano]="16" /> {{ titulo() }}
        </p>
        <ul class="space-y-1.5">
          @for (g of guias(); track g.id) {
            <li class="rounded-md bg-superficie">
              <div class="flex flex-wrap items-center gap-1">
                <button type="button" class="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-md px-3 text-left text-sm font-medium hover:bg-superficie-2"
                        [attr.aria-expanded]="abierta()?.id === g.id" (click)="alternar(g)">
                  <span class="min-w-0 flex-1">{{ g.titulo }}</span>
                  <app-icono [nombre]="abierta()?.id === g.id ? 'arriba' : 'abajo'" [tamano]="16" class="text-texto-3" />
                </button>
                @if (seleccionable()) {
                  <button type="button" class="btn-secundario btn-sm btn-alternar mr-1"
                          [attr.aria-pressed]="seleccionada() === g.id" (click)="seleccionar.emit(seleccionada() === g.id ? null : g.id)">
                    @if (seleccionada() === g.id) { <app-icono nombre="check" [tamano]="14" /> }
                    {{ seleccionada() === g.id ? textoElegida() : textoElegir() }}
                  </button>
                }
              </div>
              @if (abierta(); as completa) {
                @if (completa.id === g.id) {
                  <div class="border-t border-borde px-3 py-3">
                    <app-guia-detalle [guia]="completa" [fotos]="fotos()" />
                  </div>
                }
              }
            </li>
          }
        </ul>
        @if (categoria()) {
          <a class="mt-2 inline-flex min-h-11 items-center gap-1 text-sm text-marca-700 hover:underline" routerLink="/guias"
             [queryParams]="{ categoria: categoria() }">Ver todas las guías <app-icono nombre="siguiente" [tamano]="14" /></a>
        }
      </section>
    }
  `,
})
export class GuiasSugeridasComponent {
  private readonly servicio = inject(GuiasService);
  /** Lab ticket tipo */
  readonly categoria = input<CategoriaGuia | null>(null);
  /** fallas_pc ids marked on the ticket */
  readonly fallas = input<readonly number[]>([]);
  /** Soporte ticket categoría */
  readonly categoriaSoporte = input<string | null>(null);
  readonly titulo = input('Guías sugeridas');
  readonly seleccionable = input(false);
  readonly seleccionada = input<number | null>(null);
  readonly textoElegir = input('Apliqué esta guía');
  readonly textoElegida = input('Guía aplicada');
  readonly seleccionar = output<number | null>();

  protected readonly guias = signal<GuiaSugerida[]>([]);
  protected readonly abierta = signal<Guia | null>(null);
  protected readonly fotos = signal<string[]>([]);
  private consulta = 0;

  constructor() {
    effect(() => {
      const criterio = { categoria: this.categoria(), fallas: this.fallas(), categoriaSoporte: this.categoriaSoporte() };
      const n = ++this.consulta;
      this.servicio.sugeridas(criterio)
        .then((l) => { if (n === this.consulta) this.guias.set(l.slice(0, MAX_SUGERIDAS)); })
        .catch(() => { if (n === this.consulta) this.guias.set([]); });
    });
    inject(DestroyRef).onDestroy(() => this.soltarFotos());
  }

  protected async alternar(g: GuiaSugerida): Promise<void> {
    this.soltarFotos();
    if (this.abierta()?.id === g.id) {
      this.abierta.set(null);
      return;
    }
    try {
      const completa = await this.servicio.ver(g.id);
      this.abierta.set(completa);
      const urls = await Promise.all(completa.fotos.map((f) => this.servicio.urlFoto(g.id, f.id).catch(() => null)));
      if (this.abierta()?.id === g.id) this.fotos.set(urls.filter((u): u is string => !!u));
      else urls.forEach((u) => u && URL.revokeObjectURL(u));
    } catch {
      this.abierta.set(null);
    }
  }

  private soltarFotos(): void {
    this.fotos().forEach((u) => URL.revokeObjectURL(u));
    this.fotos.set([]);
  }
}
