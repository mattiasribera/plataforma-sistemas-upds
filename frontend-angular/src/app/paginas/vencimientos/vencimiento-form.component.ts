import { Component, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { BuscadorComponent, OpcionBuscador } from '../../compartido/buscador.component';
import { CampoFechaComponent } from '../../compartido/campo-fecha.component';
import { FechaPipe } from '../../compartido/fecha.pipe';
import { formatoDinero } from './dinero';
import { Ambiente } from '../../core/modelos';
import { RenovacionVencimiento, TIPOS_VENCIMIENTO, TipoVencimiento } from '../../core/vencimientos.service';

/** Item being written; cost as text so an empty field means "no cost" */
export interface BorradorVencimiento {
  id: number | null;
  tipo: TipoVencimiento;
  nombre: string;
  proveedor: string;
  fecha_vencimiento: string | null;
  renovacion_automatica: boolean;
  costo: string;
  moneda: string;
  responsable_id: number | null;
  ambiente_id: number | null;
  /** Covered office asset; only offered (and sent) for a garantía */
  activo_id: number | null;
  notas: string;
}

/**
 * Create/edit form of an expiring item (presentational). The renewal history is read-only
 * here; renewals are made with "Renovar" (container).
 */
@Component({
  selector: 'app-vencimiento-form',
  imports: [FormsModule, BuscadorComponent, CampoFechaComponent, FechaPipe],
  template: `
    @let b = borrador();
    <form id="form-vencimiento" class="space-y-3" (ngSubmit)="guardar.emit()">
      <div class="grid gap-3 sm:grid-cols-2">
        <div>
          <label class="etiqueta" for="v-tipo">Tipo *</label>
          <select id="v-tipo" class="campo min-h-11" [(ngModel)]="b.tipo" name="tipo">
            @for (t of tipos; track t.valor) { <option [ngValue]="t.valor">{{ t.texto }}</option> }
          </select>
        </div>
        <div>
          <label class="etiqueta" for="v-fecha">Fecha de vencimiento *</label>
          <app-campo-fecha inputId="v-fecha" [(valor)]="b.fecha_vencimiento" [permitirBorrar]="false" />
        </div>
      </div>
      <div>
        <label class="etiqueta" for="v-nombre">Nombre *</label>
        <input id="v-nombre" class="campo" maxlength="150" required [(ngModel)]="b.nombre" name="nombre" placeholder="Ej: Licencia Windows Server, certificado SSL upds.edu.bo">
      </div>
      <div class="grid gap-3 sm:grid-cols-2">
        <div>
          <label class="etiqueta" for="v-proveedor">Proveedor</label>
          <input id="v-proveedor" class="campo" maxlength="150" [(ngModel)]="b.proveedor" name="proveedor" placeholder="Ej: Fortinet, Microsoft">
        </div>
        <div>
          <label class="etiqueta" for="v-responsable">Responsable</label>
          <select id="v-responsable" class="campo min-h-11" [(ngModel)]="b.responsable_id" name="responsable">
            <option [ngValue]="null">Sin responsable</option>
            @for (r of responsables(); track r.id) { <option [ngValue]="r.id">{{ r.nombre }}</option> }
          </select>
        </div>
      </div>
      <div class="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div>
          <label class="etiqueta" for="v-costo">Costo</label>
          <input id="v-costo" class="campo" type="number" min="0" step="0.01" inputmode="decimal" [(ngModel)]="b.costo" name="costo" placeholder="Opcional">
        </div>
        <div>
          <label class="etiqueta" for="v-moneda">Moneda</label>
          <select id="v-moneda" class="campo min-h-11" [(ngModel)]="b.moneda" name="moneda">
            @for (m of monedasCon(b.moneda); track m) { <option [value]="m">{{ m }}</option> }
          </select>
        </div>
        <div class="col-span-2 sm:col-span-1">
          <label class="etiqueta" for="v-lab">Laboratorio</label>
          <select id="v-lab" class="campo min-h-11" [(ngModel)]="b.ambiente_id" name="ambiente">
            <option [ngValue]="null">Ninguno</option>
            @for (l of laboratorios(); track l.id) { <option [ngValue]="l.id">{{ l.codigo }}</option> }
          </select>
        </div>
      </div>
      @if (b.tipo === 'garantia') {
        <div>
          <span class="etiqueta" id="v-activo">Activo cubierto</span>
          <app-buscador role="group" aria-labelledby="v-activo" [opciones]="activos()" [(valor)]="b.activo_id"
                        placeholder="Busca por código, marca o modelo (opcional)" />
        </div>
      }
      <label class="toque flex items-center gap-2 text-sm">
        <input type="checkbox" class="h-5 w-5 accent-marca-600" [(ngModel)]="b.renovacion_automatica" name="automatica"> Se renueva automáticamente
      </label>
      <div>
        <label class="etiqueta" for="v-notas">Notas</label>
        <textarea id="v-notas" class="campo" rows="3" maxlength="2000" [(ngModel)]="b.notas" name="notas"
                  placeholder="Contacto del proveedor, número de contrato, dónde está la licencia…"></textarea>
      </div>
    </form>

    @if (b.id !== null) {
      <section class="mt-4 border-t border-borde pt-3" aria-labelledby="v-historial">
        <h3 id="v-historial" class="etiqueta">Historial de renovaciones</h3>
        @if (renovaciones().length) {
          <ul class="space-y-2 text-sm">
            @for (r of renovaciones(); track r.id) {
              <li class="rounded-md bg-superficie-2 px-3 py-2">
                <span class="font-medium text-texto">{{ r.fecha_anterior | fecha }} → {{ r.fecha_nueva | fecha }}</span>
                @if (r.costo !== null) { <span class="text-texto-2"> · <span class="font-mono">{{ dinero(r.costo, b.moneda) }}</span></span> }
                <span class="block text-xs text-texto-3">{{ r.renovado_por ?? 'Sistema' }} · {{ r.renovado_en | fecha: 'fechaHora' }}</span>
                @if (r.nota) { <span class="block text-texto-2">{{ r.nota }}</span> }
              </li>
            }
          </ul>
        } @else {
          <p class="text-sm text-texto-3">Todavía no se renovó.</p>
        }
      </section>
    }
  `,
})
export class VencimientoFormComponent {
  readonly borrador = input.required<BorradorVencimiento>();
  readonly responsables = input<{ id: number; nombre: string }[]>([]);
  readonly laboratorios = input<Ambiente[]>([]);
  /** Office assets for the garantía picker (`/activos/opciones`) */
  readonly activos = input<OpcionBuscador[]>([]);
  readonly renovaciones = input<RenovacionVencimiento[]>([]);
  readonly guardar = output<void>();

  protected readonly dinero = formatoDinero;

  protected readonly tipos = TIPOS_VENCIMIENTO;
  /** BOB and USD, plus the item's own currency if it is another one */
  protected monedasCon(actual: string): string[] {
    return ['BOB', 'USD'].includes(actual) ? ['BOB', 'USD'] : ['BOB', 'USD', actual];
  }
}
