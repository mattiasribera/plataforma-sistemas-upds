import { Component, input, model } from '@angular/core';
import { IconoComponent } from '../../compartido/icono.component';
import { OpcionInsumo } from '../../core/insumos.service';
import { cantidadConUnidad, INSUMOS_POR_ATENCION_MAX, LineaInsumo } from '../inventario/insumos';

/**
 * "Insumos usados" lines of the Soporte resolve form (presentational): insumo (with the stock
 * left) + cantidad, several lines, up to 10. Each line becomes a salida linked to the ticket.
 */
@Component({
  selector: 'app-insumos-usados',
  imports: [IconoComponent],
  template: `
    <fieldset class="space-y-2">
      <legend class="etiqueta">Insumos usados <span class="font-normal text-texto-3">(opcional)</span></legend>
      @for (l of lineas(); track $index; let i = $index) {
        <div class="flex flex-wrap items-center gap-2">
          <select class="campo min-h-11 min-w-0 flex-1" [attr.aria-label]="'Insumo de la línea ' + (i + 1)"
                  (change)="cambiar(i, { insumo_id: numero($any($event.target).value) })">
            <option value="" [selected]="l.insumo_id === null">Elige un insumo…</option>
            @for (o of opciones(); track o.id) {
              <option [value]="o.id" [selected]="o.id === l.insumo_id" [disabled]="o.stock <= 0 && o.id !== l.insumo_id">{{ o.nombre }} · {{ o.codigo }} (quedan {{ quedan(o) }})</option>
            }
          </select>
          <input class="campo w-24 text-center" type="number" inputmode="numeric" min="1" step="1" [attr.aria-label]="'Cantidad de la línea ' + (i + 1)"
                 [value]="l.cantidad ?? ''" (input)="cambiar(i, { cantidad: numero($any($event.target).value) })">
          <button type="button" class="btn-icono text-critico-texto" [attr.aria-label]="'Quitar la línea ' + (i + 1)" (click)="quitar(i)">
            <app-icono nombre="eliminar" [tamano]="16" />
          </button>
        </div>
      }
      @if (!opciones().length) {
        <p class="text-xs text-texto-3">No hay insumos activos en el inventario.</p>
      } @else if (lineas().length < maximo) {
        <button type="button" class="btn-secundario btn-sm" (click)="agregar()"><app-icono nombre="agregar" [tamano]="14" /> Agregar insumo</button>
      }
    </fieldset>
  `,
})
export class InsumosUsadosComponent {
  readonly opciones = input<OpcionInsumo[]>([]);
  readonly lineas = model<LineaInsumo[]>([]);

  protected readonly maximo = INSUMOS_POR_ATENCION_MAX;

  protected quedan(o: OpcionInsumo): string {
    return cantidadConUnidad(o.stock, o.unidad);
  }

  protected numero(valor: string): number | null {
    return valor === '' ? null : Number(valor);
  }

  protected agregar(): void {
    this.lineas.update((ls) => [...ls, { insumo_id: null, cantidad: 1 }]);
  }

  protected quitar(i: number): void {
    this.lineas.update((ls) => ls.filter((_, j) => j !== i));
  }

  protected cambiar(i: number, cambio: Partial<LineaInsumo>): void {
    this.lineas.update((ls) => ls.map((l, j) => (j === i ? { ...l, ...cambio } : l)));
  }
}
