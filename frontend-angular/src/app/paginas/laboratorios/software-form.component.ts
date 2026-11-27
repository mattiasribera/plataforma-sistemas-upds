import { Component, input, OnInit, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Software, SoftwareNuevo } from '../../core/modelos';
import { LICENCIAS, TIPOS_SOFTWARE } from './software-filtros';

/**
 * Software form (presentational), same fields as Django `software.html`:
 * nombre, licencia, uso and the esencial/docentes/activo flags, plus upstream's
 * tipo, categoria, version and notas (migration 0046). Submitted by a
 * button outside the form through `idForm` (modal footer).
 */
@Component({
  selector: 'app-software-form',
  imports: [FormsModule],
  template: `
    <form class="grid gap-3 sm:grid-cols-2" [id]="idForm()" (ngSubmit)="enviar()">
      <div class="sm:col-span-2">
        <label class="etiqueta" for="sw-nombre">Nombre *</label>
        <input id="sw-nombre" class="campo" maxlength="150" [(ngModel)]="datos.nombre" name="nombre" placeholder="Ej: SPSS 29" required>
      </div>
      <div>
        <label class="etiqueta" for="sw-tipo">Tipo</label>
        <select id="sw-tipo" class="campo" [(ngModel)]="datos.tipo" name="tipo">
          @for (t of tipos; track t.valor) { <option [ngValue]="t.valor">{{ t.texto }}</option> }
        </select>
      </div>
      <div>
        <label class="etiqueta" for="sw-categoria">Categoría</label>
        <input id="sw-categoria" class="campo" maxlength="40" [(ngModel)]="datos.categoria" name="categoria" placeholder="Ej: Programación">
      </div>
      <div>
        <label class="etiqueta" for="sw-version">Versión</label>
        <input id="sw-version" class="campo" maxlength="40" [(ngModel)]="datos.version" name="version" placeholder="Ej: 2024">
      </div>
      <div>
        <label class="etiqueta" for="sw-licencia">Licencia</label>
        <select id="sw-licencia" class="campo" [(ngModel)]="datos.licencia" name="licencia">
          @for (l of licencias; track l.valor) { <option [ngValue]="l.valor">{{ l.texto }}</option> }
        </select>
      </div>
      <div>
        <label class="etiqueta" for="sw-uso">Uso</label>
        <input id="sw-uso" class="campo" maxlength="250" [(ngModel)]="datos.uso" name="uso" placeholder="Ej: estadística">
      </div>
      <div class="sm:col-span-2">
        <label class="etiqueta" for="sw-notas">Notas</label>
        <textarea id="sw-notas" class="campo" rows="2" maxlength="300" [(ngModel)]="datos.notas" name="notas" placeholder="Ej: pedir la clave de activación al Jefe"></textarea>
      </div>
      <div class="flex flex-wrap gap-4 text-sm sm:col-span-2">
        <label class="flex items-center gap-2"><input type="checkbox" [(ngModel)]="datos.esencial" name="esencial"> Esencial (debe estar en todos los labs)</label>
        <label class="flex items-center gap-2"><input type="checkbox" [(ngModel)]="datos.docentes" name="docentes"> Lo usan docentes</label>
        <label class="flex items-center gap-2"><input type="checkbox" [(ngModel)]="datos.activo" name="activo"> Activo</label>
      </div>
    </form>
  `,
})
export class SoftwareFormComponent implements OnInit {
  readonly idForm = input.required<string>();
  /** Software to edit; null for a new one */
  readonly inicial = input<Software | null>(null);
  readonly guardar = output<SoftwareNuevo>();

  protected readonly licencias = LICENCIAS;
  protected readonly tipos = TIPOS_SOFTWARE;
  protected datos: SoftwareNuevo = {
    nombre: '', licencia: 'gratuita', uso: '', esencial: false, docentes: false, activo: true,
    tipo: 'programa', categoria: null, version: null, notas: null,
  };

  ngOnInit(): void {
    const s = this.inicial();
    if (s) {
      this.datos = {
        nombre: s.nombre, licencia: s.licencia, uso: s.uso, esencial: s.esencial, docentes: s.docentes, activo: s.activo,
        tipo: s.tipo, categoria: s.categoria, version: s.version, notas: s.notas,
      };
    }
  }

  protected enviar(): void {
    const opcional = (v: string | null) => v?.trim() || null;
    this.guardar.emit({
      ...this.datos, nombre: this.datos.nombre.trim(), uso: this.datos.uso.trim(),
      categoria: opcional(this.datos.categoria), version: opcional(this.datos.version), notas: opcional(this.datos.notas),
    });
  }
}
