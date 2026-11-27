import { Component, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { BuscadorComponent, OpcionBuscador } from '../../compartido/buscador.component';
import { CampoFechaComponent } from '../../compartido/campo-fecha.component';
import { BorradorActivo, ESTADOS_ACTIVO, TIPOS_ACTIVO } from './inventario';

/**
 * Create/edit form of an office asset (presentational). The área comes from the Soporte
 * jerarquía (`/jerarquia/arbol`, readable by every signed-in user) through a search field.
 */
@Component({
  selector: 'app-activo-form',
  imports: [FormsModule, BuscadorComponent, CampoFechaComponent],
  template: `
    @let b = borrador();
    <form id="form-activo" class="space-y-3" (ngSubmit)="guardar.emit()">
      <div class="grid gap-3 sm:grid-cols-2">
        <div>
          <label class="etiqueta" for="a-codigo">Código de activo *</label>
          <input id="a-codigo" class="campo font-mono" maxlength="40" required [(ngModel)]="b.codigo_activo" name="codigo"
                 placeholder="Ej: UPDS-SIS-0123" autocomplete="off">
        </div>
        <div>
          <label class="etiqueta" for="a-tipo">Tipo *</label>
          <select id="a-tipo" class="campo min-h-11" [(ngModel)]="b.tipo" name="tipo">
            @for (t of tipos; track t.valor) { <option [ngValue]="t.valor">{{ t.texto }}</option> }
          </select>
        </div>
      </div>
      <div>
        <span class="etiqueta" id="a-area">Área *</span>
        <app-buscador role="group" aria-labelledby="a-area" [opciones]="areas()" [(valor)]="b.area_id" placeholder="Busca el área por nombre" />
      </div>
      <div class="grid gap-3 sm:grid-cols-2">
        <div>
          <label class="etiqueta" for="a-estado">Estado *</label>
          <select id="a-estado" class="campo min-h-11" [(ngModel)]="b.estado" name="estado">
            @for (e of estados; track e.valor) { <option [ngValue]="e.valor">{{ e.texto }}</option> }
          </select>
        </div>
        <div>
          <label class="etiqueta" for="a-responsable">Responsable</label>
          <input id="a-responsable" class="campo" maxlength="120" [(ngModel)]="b.responsable" name="responsable" placeholder="Quién lo usa o lo tiene a cargo">
        </div>
      </div>
      <div>
        <label class="etiqueta" for="a-ubicacion">Ubicación</label>
        <input id="a-ubicacion" class="campo" maxlength="120" [(ngModel)]="b.ubicacion" name="ubicacion" placeholder="Ej: Bloque B, oficina 204">
      </div>
      <div class="grid gap-3 sm:grid-cols-3">
        <div>
          <label class="etiqueta" for="a-marca">Marca</label>
          <input id="a-marca" class="campo" maxlength="60" [(ngModel)]="b.marca" name="marca" placeholder="Ej: HP">
        </div>
        <div>
          <label class="etiqueta" for="a-modelo">Modelo</label>
          <input id="a-modelo" class="campo" maxlength="60" [(ngModel)]="b.modelo" name="modelo" placeholder="Ej: ProDesk 400 G7">
        </div>
        <div>
          <label class="etiqueta" for="a-serie">Número de serie</label>
          <input id="a-serie" class="campo font-mono" maxlength="60" [(ngModel)]="b.numero_serie" name="serie" autocomplete="off">
        </div>
      </div>
      <div class="grid gap-3 sm:grid-cols-2">
        <div>
          <label class="etiqueta" for="a-compra">Fecha de compra</label>
          <app-campo-fecha inputId="a-compra" [(valor)]="b.fecha_compra" />
        </div>
        <div>
          <label class="etiqueta" for="a-garantia">Garantía hasta</label>
          <app-campo-fecha inputId="a-garantia" [(valor)]="b.garantia_hasta" [min]="b.fecha_compra" />
        </div>
      </div>
      <div class="grid gap-3 sm:grid-cols-2">
        <div>
          <label class="etiqueta" for="a-ip">IP</label>
          <input id="a-ip" class="campo font-mono" maxlength="45" inputmode="decimal" [(ngModel)]="b.ip" name="ip" placeholder="Ej: 192.168.1.20" autocomplete="off">
        </div>
        <div>
          <label class="etiqueta" for="a-mac">MAC</label>
          <input id="a-mac" class="campo font-mono" maxlength="17" [(ngModel)]="b.mac" name="mac" placeholder="AA:BB:CC:DD:EE:FF" autocomplete="off">
        </div>
      </div>
      <div>
        <label class="etiqueta" for="a-notas">Notas</label>
        <textarea id="a-notas" class="campo" rows="3" maxlength="500" [(ngModel)]="b.notas" name="notas"
                  placeholder="Accesorios, proveedor, número de factura…"></textarea>
      </div>
    </form>
  `,
})
export class ActivoFormComponent {
  readonly borrador = input.required<BorradorActivo>();
  /** Active áreas: name + sector › dependencia as subtext */
  readonly areas = input<OpcionBuscador[]>([]);
  readonly guardar = output<void>();

  protected readonly tipos = TIPOS_ACTIVO;
  protected readonly estados = ESTADOS_ACTIVO;
}
