import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconoComponent } from '../../compartido/icono.component';

/**
 * Segmented switch between the inventory sections (Equipos / Insumos / Movimientos of insumos). They
 * are plain links, so each section keeps its own deep-linkable route.
 */
@Component({
  selector: 'app-inventario-secciones',
  imports: [RouterLink, IconoComponent],
  template: `
    <nav class="mb-4 inline-flex max-w-full overflow-x-auto rounded-control bg-superficie-3 p-1" aria-label="Secciones del inventario">
      @for (s of secciones; track s.clave) {
        <a [routerLink]="s.ruta" class="toque inline-flex items-center gap-1.5 rounded-lg px-4 text-sm font-medium"
           [class]="s.clave === actual() ? 'bg-superficie text-texto shadow-sombra-1' : 'text-texto-2 hover:text-texto'"
           [attr.aria-current]="s.clave === actual() ? 'page' : null">
          <app-icono [nombre]="s.icono" [tamano]="16" /> {{ s.texto }}
        </a>
      }
    </nav>
  `,
})
export class InventarioSeccionesComponent {
  readonly actual = input.required<'equipos' | 'insumos' | 'movimientos'>();

  protected readonly secciones = [
    { clave: 'equipos', texto: 'Equipos', ruta: '/inventario', icono: 'inventario' },
    { clave: 'insumos', texto: 'Insumos', ruta: '/inventario/insumos', icono: 'insumo' },
    { clave: 'movimientos', texto: 'Movimientos', ruta: '/inventario/insumos/movimientos', icono: 'historial' },
  ] as const;
}
