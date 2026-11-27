import { Component, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { BorradorInsumo, TIPOS_INSUMO, UNIDADES_INSUMO } from './insumos';

/** Create/edit form of an insumo (presentational). The stock never changes here: it moves by movements. */
@Component({
  selector: 'app-insumo-form',
  imports: [FormsModule],
  template: `
    @let b = borrador();
    <form id="form-insumo" class="space-y-3" (ngSubmit)="guardar.emit()">
      <div class="grid gap-3 sm:grid-cols-3">
        <div>
          <label class="etiqueta" for="i-codigo">Código *</label>
          <input id="i-codigo" class="campo font-mono" maxlength="40" required [(ngModel)]="b.codigo" name="codigo" placeholder="Ej: TON-85A" autocomplete="off">
        </div>
        <div class="sm:col-span-2">
          <label class="etiqueta" for="i-nombre">Nombre *</label>
          <input id="i-nombre" class="campo" maxlength="120" required [(ngModel)]="b.nombre" name="nombre" placeholder="Ej: Tóner HP 85A">
        </div>
      </div>
      <div class="grid gap-3 sm:grid-cols-3">
        <div>
          <label class="etiqueta" for="i-tipo">Tipo *</label>
          <select id="i-tipo" class="campo min-h-11" [(ngModel)]="b.tipo" name="tipo">
            @for (t of tipos; track t.valor) { <option [ngValue]="t.valor">{{ t.texto }}</option> }
          </select>
        </div>
        <div>
          <label class="etiqueta" for="i-unidad">Unidad *</label>
          <select id="i-unidad" class="campo min-h-11" [(ngModel)]="b.unidad" name="unidad">
            @for (u of unidades; track u.valor) { <option [ngValue]="u.valor">{{ u.texto }}</option> }
          </select>
        </div>
        <div>
          <label class="etiqueta" for="i-minimo">Stock mínimo</label>
          <input id="i-minimo" class="campo" type="number" inputmode="numeric" min="0" step="1" [(ngModel)]="b.stock_minimo" name="minimo"
                 aria-describedby="i-minimo-ayuda">
          <p id="i-minimo-ayuda" class="mt-1 text-xs text-texto-3">Con 0 no avisa. Por debajo, los Jefes reciben un aviso.</p>
        </div>
      </div>
      <div>
        <label class="etiqueta" for="i-compatible">Compatible con</label>
        <input id="i-compatible" class="campo" maxlength="200" [(ngModel)]="b.compatible_con" name="compatible" placeholder="Ej: HP LaserJet P1102, M1132">
      </div>
      <div>
        <label class="etiqueta" for="i-notas">Notas</label>
        <textarea id="i-notas" class="campo" rows="2" maxlength="500" [(ngModel)]="b.notas" name="notas"></textarea>
      </div>
      @if (editando()) {
        <label class="flex min-h-11 items-center gap-2 text-sm text-texto">
          <input type="checkbox" class="h-4 w-4" [(ngModel)]="b.activo" name="activo">
          Activo (si lo desactivas, se oculta de las listas y no admite movimientos)
        </label>
      }
    </form>
  `,
})
export class InsumoFormComponent {
  readonly borrador = input.required<BorradorInsumo>();
  readonly editando = input(false);
  readonly guardar = output<void>();

  protected readonly tipos = TIPOS_INSUMO;
  protected readonly unidades = UNIDADES_INSUMO;
}
