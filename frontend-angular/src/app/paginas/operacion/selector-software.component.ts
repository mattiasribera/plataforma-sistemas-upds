import { Component, computed, input, model, signal } from '@angular/core';
import { IconoComponent } from '../../compartido/icono.component';
import { Software } from '../../core/modelos';
import { filtrarCatalogo, MAX_PROGRAMAS, nombresProgramas } from '../../core/software-ticket';

/**
 * Multi-select over the software catalogue (presentational): search by name, programs and
 * ISO images marked, up to 20. Inactive programs are not offered (one already on an old
 * ticket stays selected). The selection is the ids in the order they were picked.
 */
@Component({
  selector: 'app-selector-software',
  imports: [IconoComponent],
  template: `
    <div class="space-y-2">
      @if (valor().length) {
        <ul class="flex flex-wrap gap-1.5" aria-label="Programas elegidos">
          @for (n of elegidos(); track n.id) {
            <li class="inline-flex items-center gap-1 rounded-full bg-acento-suave py-0.5 pl-2.5 pr-1 text-xs font-medium text-acento-texto">
              {{ n.nombre }}
              <button type="button" class="toque-ampliado inline-flex h-5 w-5 items-center justify-center rounded-full hover:bg-superficie"
                      [attr.aria-label]="'Quitar ' + n.nombre" (click)="alternar(n.id)"><app-icono nombre="cerrar" [tamano]="12" /></button>
            </li>
          }
        </ul>
      }
      <input [id]="inputId()" class="campo" type="search" autocomplete="off" [value]="texto()" (input)="texto.set($any($event.target).value)"
             placeholder="Buscar en el catálogo (ej: SPSS, Ubuntu)" [attr.aria-describedby]="inputId() + '-ayuda'">
      <div class="max-h-48 overflow-y-auto overscroll-contain rounded-lg border border-borde" role="group" [attr.aria-label]="etiqueta()">
        @for (s of opciones(); track s.id) {
          <label class="flex cursor-pointer items-center gap-2 border-b border-borde px-3 py-2 text-sm last:border-b-0 hover:bg-superficie-2">
            <input type="checkbox" class="h-4 w-4 shrink-0 accent-marca-600" [checked]="valor().includes(s.id)"
                   [disabled]="!valor().includes(s.id) && lleno()" (change)="alternar(s.id)">
            <span class="min-w-0 flex-1 truncate">{{ s.nombre }}@if (s.version) { <span class="text-texto-3"> {{ s.version }}</span> }</span>
            @if (s.tipo === 'iso') { <span class="chip shrink-0 bg-superficie-3 text-texto-2">ISO</span> }
          </label>
        } @empty {
          <p class="px-3 py-3 text-sm text-texto-3">{{ catalogo().length ? 'Ningún programa coincide.' : 'Cargando catálogo…' }}</p>
        }
      </div>
      <p [id]="inputId() + '-ayuda'" class="text-[13px] text-texto-3">
        {{ valor().length }} de {{ maximo }} · ¿No está en el catálogo? Pide al encargado que lo agregue en Software.
      </p>
    </div>
  `,
})
export class SelectorSoftwareComponent {
  /** Software catalogue (`/software`) */
  readonly catalogo = input<readonly Software[]>([]);
  readonly valor = model<number[]>([]);
  readonly inputId = input('selector-software');
  readonly etiqueta = input('Programas del catálogo');

  protected readonly maximo = MAX_PROGRAMAS;
  protected readonly texto = signal('');
  protected readonly lleno = computed(() => this.valor().length >= MAX_PROGRAMAS);
  protected readonly opciones = computed(() => filtrarCatalogo(this.catalogo(), this.texto(), this.valor()).slice(0, 60));
  protected readonly elegidos = computed(() => {
    const nombres = nombresProgramas(this.valor(), this.catalogo());
    return this.valor().map((id, i) => ({ id, nombre: nombres[i] }));
  });

  protected alternar(id: number): void {
    const actual = this.valor();
    if (actual.includes(id)) this.valor.set(actual.filter((x) => x !== id));
    else if (!this.lleno()) this.valor.set([...actual, id]);
  }
}
