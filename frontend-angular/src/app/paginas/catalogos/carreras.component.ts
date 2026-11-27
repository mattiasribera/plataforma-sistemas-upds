import { Component, computed, inject, signal } from '@angular/core';
import { FiltroBarra, OpcionFiltro, ValorFiltro } from '../../compartido/barra-filtros';
import { CampoCrud, ColumnaCrud, CrudTablaComponent } from '../../compartido/crud-tabla.component';
import { CatalogosService } from '../../core/catalogos.service';

/** Catálogo de facultades (tabla "carreras") */
const OPCIONES_ESTADO: OpcionFiltro[] = [
  { valor: 'activas', texto: 'Activas' },
  { valor: 'inactivas', texto: 'Inactivas' },
];

@Component({
  selector: 'app-carreras',
  imports: [CrudTablaComponent],
  template: `
    <app-crud-tabla titulo="Facultades" descripcion="Facultades de la universidad. El color se usa en el calendario."
                    tabla="carreras" [filas]="filtradas()" [campos]="campos" [columnas]="columnas" [claveFiltros]="estado()" [filtrosBarra]="filtrosBarra()"
                    (elegirFiltro)="estado.set($any($event.valor ?? ''))" (limpiarFiltros)="estado.set('')"
                    [valoresNuevos]="{ color: '#2563eb', activo: true }">
    </app-crud-tabla>
  `,
})
export class CarrerasComponent {
  protected readonly catalogos = inject(CatalogosService);
  /** '' = todas · 'activas' · 'inactivas' */
  protected readonly estado = signal('');
  protected readonly filtrosBarra = computed<FiltroBarra[]>(() => [
    { clave: 'estado', etiqueta: 'Estado', valor: this.estado(), todos: '', textoTodos: 'Todas', opciones: OPCIONES_ESTADO },
  ]);
  protected readonly filtradas = computed(() =>
    this.catalogos.carreras().filter((c) => !this.estado() || c.activo === (this.estado() === 'activas')));

  protected readonly campos: CampoCrud[] = [
    { clave: 'nombre', etiqueta: 'Nombre', tipo: 'texto', requerido: true, completo: true },
    { clave: 'sigla', etiqueta: 'Sigla', tipo: 'texto' },
    { clave: 'color', etiqueta: 'Color', tipo: 'color' },
    { clave: 'activo', etiqueta: 'Activa', tipo: 'check' },
  ];
  protected readonly columnas: ColumnaCrud[] = [
    { clave: 'color', etiqueta: '', tipo: 'color' },
    { clave: 'nombre', etiqueta: 'Nombre' },
    { clave: 'sigla', etiqueta: 'Sigla', tipo: 'chip' },
    { clave: 'activo', etiqueta: 'Activa', tipo: 'check' },
  ];
}
