import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FiltroBarra, OpcionFiltro, ValorFiltro } from '../../compartido/barra-filtros';
import { CampoCrud, ColumnaCrud, CrudTablaComponent } from '../../compartido/crud-tabla.component';
import { FormMateria, materiaAFormulario, MateriaFormComponent, materiaNueva } from '../../compartido/materia-form.component';
import { AsignacionesService } from '../../core/asignaciones.service';
import { CatalogosService } from '../../core/catalogos.service';
import { Materia } from '../../core/modelos';
import { NotificacionesService } from '../../core/notificaciones.service';

/** -1 = materias que todavía no se dictan en ninguna facultad */
const SIN_FACULTAD = -1;

/**
 * Catálogo general de materias. La materia no tiene facultad propia: la
 * facultad sale de sus asignaciones (dónde se dicta), y por eso se puede
 * filtrar por facultad, por si requiere laboratorio y por estado.
 */
const OPCIONES_ESTADO: OpcionFiltro[] = [
  { valor: 'activas', texto: 'Activas' },
  { valor: 'inactivas', texto: 'Inactivas' },
];

@Component({
  selector: 'app-materias',
  imports: [CrudTablaComponent, MateriaFormComponent],
  template: `
    <app-crud-tabla titulo="Materias" descripcion="Catálogo general de materias. La facultad sale de las asignaciones donde se dicta."
                    tabla="materias" [filas]="filtradas()" [campos]="campos" [columnas]="columnas" [claveFiltros]="claveFiltros()" [filtrosBarra]="filtrosBarra()"
                    (elegirFiltro)="elegirFiltro($event.clave, $event.valor)" (limpiarFiltros)="limpiarFiltros()"
                    [editorPropio]="true" (pedirNuevo)="form.set(nueva())" (pedirEditar)="form.set(aFormulario($event))">
    </app-crud-tabla>
    <app-materia-form [datos]="form()" (cerrar)="form.set(null)" (guardado)="form.set(null)" />
  `,
})
export class MateriasComponent {
  protected readonly catalogos = inject(CatalogosService);
  private readonly asignaciones = inject(AsignacionesService);
  private readonly notificaciones = inject(NotificacionesService);

  /** Materia abierta en el modal (null = cerrado); el modal es el mismo del alta rápida */
  protected readonly form = signal<FormMateria | null>(null);
  protected readonly nueva = () => materiaNueva();
  protected aFormulario(fila: Record<string, unknown>): FormMateria {
    return materiaAFormulario(fila as unknown as Materia);
  }

  /** Filtros: facultad (0 = todas), laboratorio ('' | 'si' | 'no') y estado ('' | 'activas' | 'inactivas') */
  protected readonly facultad = signal(0);
  protected readonly laboratorio = signal('');
  protected readonly estado = signal('');
  protected readonly filtrosBarra = computed<FiltroBarra[]>(() => [
    { clave: 'facultad', etiqueta: 'Facultad', valor: this.facultad(), todos: 0, textoTodos: 'Todas',
      opciones: [...this.catalogos.carreras().map((c) => ({ valor: c.id, texto: c.nombre })),
        { valor: SIN_FACULTAD, texto: 'Sin facultad (sin asignaciones)' }] },
    { clave: 'laboratorio', etiqueta: 'Laboratorio', valor: this.laboratorio(), todos: '', textoTodos: 'Con y sin',
      opciones: [{ valor: 'si', texto: 'Requiere laboratorio' }, { valor: 'no', texto: 'No requiere' }] },
    { clave: 'estado', etiqueta: 'Estado', valor: this.estado(), todos: '', textoTodos: 'Todas', opciones: OPCIONES_ESTADO },
  ]);
  protected readonly claveFiltros = computed(() => `${this.facultad()}|${this.laboratorio()}|${this.estado()}`);

  /** Facultades donde se dicta cada materia (materia_id -> ids de facultad) */
  private readonly facultadesPorMateria = signal(new Map<number, Set<number>>());

  protected readonly filtradas = computed(() => {
    const f = this.facultad();
    const lab = this.laboratorio();
    const estado = this.estado();
    const mapa = this.facultadesPorMateria();
    return this.catalogos.materias().filter((m) =>
      (!f || (f === SIN_FACULTAD ? !mapa.get(m.id)?.size : !!mapa.get(m.id)?.has(f))) &&
      (!lab || m.requiere_laboratorio === (lab === 'si')) &&
      (!estado || m.activo === (estado === 'activas')));
  });

  constructor() {
    // Se relee al cambiar las materias (alta o edición)
    effect(() => {
      this.catalogos.materias();
      untracked(() => void this.cargarFacultades());
    });
  }

  /** Facultad de cada materia según sus asignaciones (GET /asignaciones) */
  private async cargarFacultades(): Promise<void> {
    try {
      const lista = await this.asignaciones.listar();
      const mapa = new Map<number, Set<number>>();
      for (const a of lista) {
        if (a.carrera_id === null || a.carrera_id === undefined) continue;
        if (!mapa.has(a.materia_id)) mapa.set(a.materia_id, new Set());
        mapa.get(a.materia_id)!.add(a.carrera_id);
      }
      this.facultadesPorMateria.set(mapa);
    } catch (e) {
      this.notificaciones.error(e, 'No se cargaron las facultades de las materias');
    }
  }

  /** "MED, ODO" (siglas de las facultades donde se dicta) */
  private textoFacultades(id: number): string {
    return [...(this.facultadesPorMateria().get(id) ?? [])]
      .map((c) => { const x = this.catalogos.mapaCarreras().get(c); return x?.sigla || x?.nombre || ''; })
      .filter(Boolean).sort().join(', ');
  }

  protected readonly campos: CampoCrud[] = [
    { clave: 'nombre', etiqueta: 'Nombre', tipo: 'texto', requerido: true, completo: true },
    { clave: 'sigla', etiqueta: 'Sigla', tipo: 'texto' },
    { clave: 'requiere_laboratorio', etiqueta: 'Requiere laboratorio', tipo: 'check' },
    { clave: 'activo', etiqueta: 'Activa', tipo: 'check' },
  ];
  protected readonly columnas: ColumnaCrud[] = [
    { clave: 'nombre', etiqueta: 'Nombre' },
    { clave: 'sigla', etiqueta: 'Sigla' },
    { clave: 'facultades', etiqueta: 'Facultades', formato: (fila) => this.textoFacultades(fila['id'] as number) || '—' },
    { clave: 'requiere_laboratorio', etiqueta: 'Laboratorio', tipo: 'check' },
    { clave: 'activo', etiqueta: 'Activa', tipo: 'check' },
  ];

  protected elegirFiltro(clave: string, valor: ValorFiltro): void {
    if (clave === 'facultad') this.facultad.set(Number(valor ?? 0));
    if (clave === 'laboratorio') this.laboratorio.set(String(valor ?? ''));
    if (clave === 'estado') this.estado.set(String(valor ?? ''));
  }

  protected limpiarFiltros(): void {
    this.facultad.set(0);
    this.laboratorio.set('');
    this.estado.set('');
  }
}
