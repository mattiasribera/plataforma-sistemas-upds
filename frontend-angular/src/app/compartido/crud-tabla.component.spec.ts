import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { CatalogosService } from '../core/catalogos.service';
import { ConfirmacionService } from '../core/confirmacion.service';
import { NotificacionesService } from '../core/notificaciones.service';
import { PermisosService } from '../core/permisos.service';
import { CampoCrud, ColumnaCrud, CrudTablaComponent } from './crud-tabla.component';

const CAMPOS: CampoCrud[] = [
  { clave: 'nombre', etiqueta: 'Nombre', tipo: 'texto', requerido: true },
  { clave: 'capacidad', etiqueta: 'Capacidad', tipo: 'numero' },
  { clave: 'tipo', etiqueta: 'Tipo', tipo: 'select', opciones: [{ valor: 'lab', texto: 'Laboratorio' }] },
  { clave: 'color', etiqueta: 'Color', tipo: 'color' },
  { clave: 'fecha', etiqueta: 'Fecha', tipo: 'fecha' },
  { clave: 'notas', etiqueta: 'Notas', tipo: 'textarea' },
  { clave: 'activo', etiqueta: 'Activo', tipo: 'check' },
];
const COLUMNAS: ColumnaCrud[] = [{ clave: 'nombre', etiqueta: 'Nombre' }];

/** Two tables on one page, as a catalogue page with tabs could render */
@Component({
  imports: [CrudTablaComponent],
  template: `
    <app-crud-tabla titulo="Ambientes" tabla="ambientes" [filas]="[]" [campos]="campos" [columnas]="columnas" />
    <app-crud-tabla titulo="Carreras" tabla="carreras" [filas]="[]" [campos]="campos" [columnas]="columnas" />
  `,
})
class DosTablas {
  readonly campos = CAMPOS;
  readonly columnas = COLUMNAS;
}

async function montar(): Promise<{ fixture: ComponentFixture<DosTablas>; el: HTMLElement }> {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [DosTablas],
    providers: [
      { provide: PermisosService, useValue: { puedeEditar: () => true } },
      { provide: CatalogosService, useValue: { guardar: vi.fn(), eliminar: vi.fn() } },
      { provide: NotificacionesService, useValue: { aviso: vi.fn(), error: vi.fn(), exito: vi.fn() } },
      { provide: ConfirmacionService, useValue: { pedir: vi.fn() } },
    ],
  });
  const fixture = TestBed.createComponent(DosTablas);
  document.body.appendChild(fixture.nativeElement);
  fixture.detectChanges();
  await fixture.whenStable();
  return { fixture, el: fixture.nativeElement as HTMLElement };
}

describe('CrudTablaComponent form labels', () => {
  it('every label.etiqueta has a for that matches the id of its field, unique across two tables', async () => {
    const { fixture, el } = await montar();
    for (const boton of el.querySelectorAll<HTMLButtonElement>('button.btn-primario')) {
      if (boton.textContent?.includes('Nuevo')) boton.click();
    }
    fixture.detectChanges();
    await fixture.whenStable();
    const etiquetas = [...el.querySelectorAll<HTMLLabelElement>('label.etiqueta')];
    // 6 labelled fields (the checkbox wraps its own label) in each of the two forms
    expect(etiquetas.length).toBe(12);
    const ids = etiquetas.map((l) => l.htmlFor);
    expect(new Set(ids).size).toBe(12);
    for (const etiqueta of etiquetas) {
      const campo = document.getElementById(etiqueta.htmlFor);
      expect(campo, `label "${etiqueta.textContent}" -> #${etiqueta.htmlFor}`).not.toBeNull();
      expect(['INPUT', 'SELECT', 'TEXTAREA']).toContain(campo!.tagName);
      expect(etiqueta.control).toBe(campo);
    }
    // Each form keeps its own id, so each Guardar submits its own form
    const formularios = [...el.querySelectorAll('form')].map((f) => f.id);
    expect(new Set(formularios).size).toBe(2);
    fixture.nativeElement.remove();
  });
});
