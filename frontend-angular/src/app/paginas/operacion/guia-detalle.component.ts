import { Component, computed, input } from '@angular/core';
import { FechaPipe } from '../../compartido/fecha.pipe';
import { CATEGORIAS_GUIA, Guia } from '../../core/guias.service';

/**
 * A guide to follow on the spot (presentational): symptom, numbered steps,
 * photos (object URLs from the container) and tags. Big text, phone first.
 */
@Component({
  selector: 'app-guia-detalle',
  imports: [FechaPipe],
  host: { class: 'block' },
  template: `
    @let g = guia();
    <div class="space-y-4">
      <div class="flex flex-wrap items-center gap-1.5">
        <span class="chip bg-marca-50 text-marca-700">{{ categoria() }}</span>
        @for (t of g.tags; track t) { <span class="chip bg-slate-100 text-slate-700">#{{ t }}</span> }
        @if (!g.activo) { <span class="chip bg-slate-100 text-slate-700">Inactiva</span> }
      </div>
      <div>
        <h3 class="text-xs font-semibold tracking-wide text-slate-600 uppercase">Problema</h3>
        <p class="text-slate-800">{{ g.problema }}</p>
      </div>
      <div>
        <h3 class="mb-1 text-xs font-semibold tracking-wide text-slate-600 uppercase">Pasos</h3>
        <ol class="space-y-2">
          @for (p of g.pasos; track $index) {
            <li class="flex gap-3">
              <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-marca-600 text-sm font-semibold text-white">{{ $index + 1 }}</span>
              <span class="pt-0.5 text-slate-800">{{ p }}</span>
            </li>
          }
        </ol>
      </div>
      @if (fotos().length) {
        <div class="grid grid-cols-2 gap-2 sm:grid-cols-3">
          @for (url of fotos(); track url) {
            <a [href]="url" target="_blank" rel="noopener" class="block overflow-hidden rounded-md bg-slate-100">
              <img [src]="url" alt="Foto de la guía" class="aspect-square w-full object-cover" loading="lazy">
            </a>
          }
        </div>
      }
      <p class="text-xs text-slate-600">{{ g.autor ?? 'Sin autor' }} · actualizada {{ g.actualizado_en | fecha: 'fechaHora' }}</p>
    </div>
  `,
})
export class GuiaDetalleComponent {
  readonly guia = input.required<Guia>();
  /** Object URLs of the photos, in order */
  readonly fotos = input<string[]>([]);

  protected readonly categoria = computed(() => CATEGORIAS_GUIA.find((c) => c.valor === this.guia().categoria)?.texto ?? this.guia().categoria);
}
