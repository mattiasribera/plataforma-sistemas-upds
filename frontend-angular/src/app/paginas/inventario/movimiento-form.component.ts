import { Component, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { BuscadorComponent, OpcionBuscador } from '../../compartido/buscador.component';
import { IconoComponent } from '../../compartido/icono.component';
import { Insumo } from '../../core/insumos.service';
import { BorradorMovimiento, cantidadConUnidad, NOMBRE_MOVIMIENTO, stockResultante } from './insumos';

/**
 * Compact form of one movement (presentational): cantidad with − / + steppers, optional área and
 * office asset, motivo (required for an ajuste, which is signed) and referencia. It previews the
 * resulting stock.
 */
@Component({
  selector: 'app-movimiento-form',
  imports: [FormsModule, BuscadorComponent, IconoComponent],
  template: `
    @let b = borrador();
    <form id="form-movimiento" class="space-y-3" (ngSubmit)="guardar.emit()">
      <p class="text-sm text-texto-2">
        <span class="font-semibold text-texto">{{ insumo().nombre }}</span> · <span class="font-mono">{{ insumo().codigo }}</span><br>
        Stock actual: {{ conUnidad(insumo().stock) }}
      </p>
      <div>
        <label class="etiqueta" for="m-cantidad">{{ b.tipo === 'ajuste' ? 'Ajuste (+ suma, − resta) *' : 'Cantidad *' }}</label>
        <div class="flex items-center gap-2">
          <button type="button" class="btn-secundario min-h-11 min-w-11" aria-label="Restar 1" (click)="paso(-1)"
                  [disabled]="b.tipo !== 'ajuste' && (b.cantidad ?? 0) <= 1">−</button>
          <input id="m-cantidad" class="campo w-28 text-center" type="number" inputmode="numeric" step="1" [min]="b.tipo === 'ajuste' ? null : 1"
                 required [(ngModel)]="b.cantidad" name="cantidad">
          <button type="button" class="btn-secundario min-h-11 min-w-11" aria-label="Sumar 1" (click)="paso(1)">+</button>
        </div>
      </div>
      <p class="rounded-control bg-superficie-3 px-3 py-2 text-sm text-texto" aria-live="polite">
        <app-icono [nombre]="b.tipo" [tamano]="14" /> {{ nombreMovimiento[b.tipo] }} → quedarán <b>{{ conUnidad(resultante()) }}</b>
        @if (insumo().stock_minimo > 0 && resultante() < insumo().stock_minimo) {
          <span class="text-critico-texto"> (bajo el mínimo de {{ insumo().stock_minimo }})</span>
        }
      </p>
      <div>
        <label class="etiqueta" for="m-motivo">Motivo{{ b.tipo === 'ajuste' ? ' *' : '' }}</label>
        <input id="m-motivo" class="campo" maxlength="300" [(ngModel)]="b.motivo" name="motivo"
               [placeholder]="b.tipo === 'ajuste' ? 'Ej: Conteo físico del depósito' : 'Opcional'">
      </div>
      @if (b.tipo !== 'ajuste') {
        <div>
          <span class="etiqueta" id="m-area">Área</span>
          <app-buscador role="group" aria-labelledby="m-area" [opciones]="areas()" [(valor)]="b.area_id" placeholder="Opcional: a qué área va o de dónde viene" />
        </div>
        <div>
          <span class="etiqueta" id="m-activo">Activo</span>
          <app-buscador role="group" aria-labelledby="m-activo" [opciones]="activos()" [(valor)]="b.activo_id" placeholder="Opcional: el equipo donde se usó" />
        </div>
        <div>
          <label class="etiqueta" for="m-referencia">Referencia</label>
          <input id="m-referencia" class="campo" maxlength="120" [(ngModel)]="b.referencia" name="referencia" placeholder="Ej: factura o pedido N.º 1234">
        </div>
      }
    </form>
  `,
})
export class MovimientoFormComponent {
  readonly borrador = input.required<BorradorMovimiento>();
  readonly insumo = input.required<Insumo>();
  readonly areas = input<OpcionBuscador[]>([]);
  readonly activos = input<OpcionBuscador[]>([]);
  readonly guardar = output<void>();

  protected readonly nombreMovimiento = NOMBRE_MOVIMIENTO;
  /** A method, not a computed: ngModel mutates the draft in place, so no signal changes */
  protected resultante(): number {
    return stockResultante(this.insumo().stock, this.borrador());
  }

  protected conUnidad(n: number): string {
    return cantidadConUnidad(n, this.insumo().unidad);
  }

  protected paso(delta: number): void {
    const b = this.borrador();
    const siguiente = (b.cantidad ?? 0) + delta;
    b.cantidad = b.tipo !== 'ajuste' ? Math.max(1, siguiente) : siguiente;
  }
}
