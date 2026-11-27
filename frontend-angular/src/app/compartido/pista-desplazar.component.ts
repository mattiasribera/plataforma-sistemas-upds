import { Component, input } from '@angular/core';
import { IconoComponent } from './icono.component';

/**
 * Hint above a table that scrolls sideways on phones (`.tabla-fija`, DESIGN.md §13):
 * "Desliza para ver más" with an arrow, hidden from `md` where the table fits.
 */
@Component({
  selector: 'app-pista-desplazar',
  imports: [IconoComponent],
  template: `
    <p class="mb-1.5 flex items-center gap-1 text-xs text-texto-3 md:hidden">
      {{ texto() }} <app-icono nombre="siguiente" [tamano]="14" />
    </p>
  `,
})
export class PistaDesplazarComponent {
  readonly texto = input('Desliza para ver más');
}
