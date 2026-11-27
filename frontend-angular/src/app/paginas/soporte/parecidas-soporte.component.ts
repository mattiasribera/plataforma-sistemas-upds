import { Component, computed, input, linkedSignal, output } from '@angular/core';
import { EstadoVacioComponent } from '../../compartido/estado-vacio.component';
import { IconoComponent } from '../../compartido/icono.component';
import { hoyIso } from '../../core/fechas';
import { filtrarParecidas, Parecida, textoUso } from './parecidas-soporte';

/** `inactivo`: no category chosen yet */
export type EstadoParecidas = 'inactivo' | 'cargando' | 'error' | 'listo';

/**
 * "Tus atenciones parecidas" (presentational): the technician's own solved tickets of the chosen
 * category, with a search box. Picking a row asks the form to fill the description and the
 * solution. The desktop column and the phone sheet render the same panel.
 */
@Component({
  selector: 'app-parecidas-soporte',
  imports: [EstadoVacioComponent, IconoComponent],
  host: { class: 'flex min-h-0 flex-col' },
  template: `
    <div class="border-b border-borde pb-3" [class]="enHoja() ? '' : 'px-4 pt-4'">
      @if (!enHoja()) { <h2 class="text-sm font-semibold text-texto">Tus atenciones parecidas</h2> }
      <p class="text-xs text-texto-3">{{ subtitulo() }}</p>
      @if (estado() === 'listo' && items().length) {
        <div class="relative mt-2">
          <span class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-texto-3"><app-icono nombre="buscar" [tamano]="16" /></span>
          <input class="campo pl-9" type="search" autocomplete="off" placeholder="Buscar en tus atenciones" aria-label="Buscar en tus atenciones parecidas"
                 [value]="busqueda()" (input)="busqueda.set($any($event.target).value)">
        </div>
      }
    </div>
    <div class="min-h-0 flex-1 overflow-y-auto" aria-live="polite">
      @switch (estado()) {
        @case ('inactivo') {
          <app-estado-vacio icono="info" titulo="Elige qué pasó" descripcion="Cuando elijas una categoría, aquí verás cómo resolviste casos parecidos." />
        }
        @case ('cargando') {
          <ul aria-label="Cargando tus atenciones" [class]="enHoja() ? '' : 'px-4'">
            @for (i of [1, 2, 3, 4]; track i) {
              <li class="space-y-2 border-b border-borde py-3 last:border-0">
                <div class="h-3 w-3/4 animate-pulse rounded-full bg-superficie-3"></div>
                <div class="h-3 w-full animate-pulse rounded-full bg-superficie-3"></div>
                <div class="h-3 w-1/3 animate-pulse rounded-full bg-superficie-3"></div>
              </li>
            }
          </ul>
        }
        @case ('error') {
          <div class="flex flex-col items-center gap-2 px-6 py-10 text-center" role="alert">
            <p class="font-semibold text-texto">No se pudieron traer tus atenciones</p>
            <p class="max-w-sm text-sm text-texto-2">Puedes seguir registrando la atención igual.</p>
            <button type="button" class="btn-secundario btn-sm mt-1" (click)="reintentar.emit()">Reintentar</button>
          </div>
        }
        @default {
          @if (!items().length) {
            <app-estado-vacio [titulo]="'Todavía no tienes registros en ' + categoria()"
                              descripcion="Cuando registres atenciones de esta categoría, aparecerán aquí para reutilizarlas." />
          } @else if (!visibles().length) {
            <app-estado-vacio variante="sin-resultados" [titulo]="'Nada con «' + busqueda().trim() + '»'"
                              descripcion="Prueba con otra palabra." accion="Limpiar búsqueda" (accionar)="busqueda.set('')" />
          } @else {
            <ul>
              @for (p of visibles(); track p.clave) {
                <li class="border-b border-borde last:border-0">
                  <button type="button" class="toque group relative block w-full py-3 pr-20 text-left transition hover:bg-superficie-2"
                          [class]="(enHoja() ? 'px-1 ' : 'px-4 ') + (p.clave === usada() ? 'bg-acento-suave shadow-[inset_3px_0_0_var(--color-acento)]' : '')"
                          [attr.aria-pressed]="p.clave === usada()" (click)="elegir.emit(p)">
                    <span class="block text-sm font-semibold text-texto">{{ p.descripcion }}</span>
                    <span class="mt-0.5 line-clamp-2 block text-xs text-texto-2">{{ p.solucion }}</span>
                    <span class="mt-1 block text-xs text-texto-3">{{ uso(p) }}</span>
                    @if (p.clave === usada()) {
                      <span class="chip absolute right-4 top-3 bg-ok-fondo text-ok-texto"><app-icono nombre="check" [tamano]="12" /> Usada</span>
                    } @else {
                      <span class="absolute right-4 top-3 text-xs font-semibold text-acento-texto opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100">Usar</span>
                    }
                  </button>
                </li>
              }
            </ul>
          }
        }
      }
    </div>
  `,
})
export class ParecidasSoporteComponent {
  readonly categoria = input('');
  readonly estado = input<EstadoParecidas>('inactivo');
  readonly items = input<readonly Parecida[]>([]);
  /** Key of the row last copied into the form */
  readonly usada = input<string | null>(null);
  /** Inside the phone sheet: the sheet already shows the title and the padding */
  readonly enHoja = input(false);

  readonly elegir = output<Parecida>();
  readonly reintentar = output<void>();

  /** Cleared whenever the category changes */
  protected readonly busqueda = linkedSignal({ source: this.categoria, computation: () => '' });
  protected readonly visibles = computed(() => filtrarParecidas(this.items(), this.busqueda()));
  protected readonly subtitulo = computed(() => {
    if (this.estado() === 'inactivo') return 'Elige una categoría para verlas';
    const n = this.items().length;
    return this.estado() === 'listo' && n ? `${this.categoria()} · ${n}` : this.categoria();
  });

  private readonly hoy = hoyIso();
  protected uso(p: Parecida): string {
    return textoUso(p, this.hoy);
  }
}
