import { Component, computed, effect, inject, signal } from '@angular/core';
import { AccionFila } from '../../compartido/acciones-fila';
import { AccionesFilaComponent } from '../../compartido/acciones-fila.component';
import { FiltroBarra, ValorFiltro } from '../../compartido/barra-filtros';
import { BarraFiltrosComponent } from '../../compartido/barra-filtros.component';
import { normalizar } from '../../compartido/buscador.component';
import { IconoComponent } from '../../compartido/icono.component';
import { paginar, PaginadorComponent } from '../../compartido/paginador.component';
import { DocenteFormComponent, docenteAFormulario, docenteNuevo, FormDocente } from '../../compartido/docente-form.component';
import { PermisosService } from '../../core/permisos.service';
import { CatalogosService } from '../../core/catalogos.service';
import { Docente } from '../../core/modelos';
import { NotificacionesService } from '../../core/notificaciones.service';
import { ConfirmacionService } from '../../core/confirmacion.service';

/**
 * Catálogo de docentes con sus carreras (una o varias) y las materias que
 * puede dictar. Se filtra por facultad, materia y estado, con paginación.
 */
@Component({
  selector: 'app-docentes',
  imports: [BarraFiltrosComponent, AccionesFilaComponent, DocenteFormComponent, IconoComponent, PaginadorComponent],
  template: `
    <div class="mb-3 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 class="text-lg font-semibold">Docentes</h2>
        <p class="text-sm text-texto-2">Un docente puede pertenecer a varias carreras y dictar varias materias.</p>
      </div>
      @if (editable()) { <button class="btn-primario" (click)="nuevo()"><app-icono nombre="agregar" [tamano]="16" /> Nuevo docente</button> }
    </div>
    <app-barra-filtros etiqueta="Filtros de docentes" placeholder="Buscar nombre, carnet o correo" [(busqueda)]="busqueda"
                       [filtros]="filtrosBarra()" (elegir)="elegirFiltro($event.clave, $event.valor)" (limpiar)="limpiar()" />

    <div class="superficie-lista overflow-x-auto">
      <table class="tabla tabla-lista tabla-apilada">
        <thead><tr><th scope="col">Docente</th><th scope="col">Carnet</th><th scope="col">Contacto</th><th scope="col">Facultades</th><th scope="col">Materias</th>
          @if (editable()) { <th scope="col"><span class="sr-only">Acciones</span></th> }</tr></thead>
        <tbody>
          @for (d of pagina(); track d.id) {
            <tr [class.opacity-50]="!d.activo">
              <td class="font-semibold">{{ d.apellidos }} {{ d.nombres }} @if (!d.activo) { <span class="chip bg-superficie-3 font-medium">inactivo</span> }</td>
              <td data-etiqueta="Carnet">{{ d.carnet }}</td>
              <td class="text-xs text-texto-3" data-etiqueta="Contacto">{{ d.telefono }}<br>{{ d.correo }}</td>
              <td data-etiqueta="Facultades">
                <div class="flex flex-wrap gap-1">
                  @for (c of d.docente_carreras ?? []; track c.carrera_id) {
                    <span class="color-dinamico chip" [style.background]="colorCarrera(c.carrera_id) + '22'" [style.color]="colorCarrera(c.carrera_id)">{{ siglaCarrera(c.carrera_id) }}</span>
                  }
                </div>
              </td>
              <td class="max-w-xs text-xs text-texto-2" data-etiqueta="Materias">{{ textoMaterias(d) }}</td>
              @if (editable()) {
                <td class="celda-acciones">
                  <app-acciones-fila [acciones]="acciones" [nombre]="d.apellidos + ' ' + d.nombres" (elegir)="$event === 'editar' ? editar(d) : eliminar(d)" />
                </td>
              }
            </tr>
          } @empty {
            <tr><td colspan="6" class="py-8 text-center text-texto-3">Sin docentes.</td></tr>
          }
        </tbody>
      </table>
    </div>
    <app-paginador [total]="filtrados().length" [(pagina)]="numeroPagina" [(porPagina)]="porPagina" nombre="docente(s)" />

    <app-docente-form [datos]="form()" (cerrar)="form.set(null)" (guardado)="form.set(null)" />
  `,
})
export class DocentesComponent {
  private readonly permisos = inject(PermisosService);
  /** Catalogues are read-only without `catalogos` editar (Encargado/Decano by default) */
  protected readonly editable = computed(() => this.permisos.puedeEditar('catalogos'));
  protected readonly catalogos = inject(CatalogosService);
  private readonly notificaciones = inject(NotificacionesService);
  private readonly confirmacion = inject(ConfirmacionService);

  protected readonly busqueda = signal('');
  protected readonly carreraFiltro = signal(0);
  protected readonly materiaFiltro = signal(0);
  /** '' = todos · 'activos' · 'inactivos' */
  protected readonly estado = signal('');
  protected readonly numeroPagina = signal(1);
  protected readonly porPagina = signal(20);
  protected readonly materiasOrdenadas = computed(() =>
    [...this.catalogos.materias()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')));
  protected readonly form = signal<FormDocente | null>(null);
  protected readonly acciones: AccionFila[] = [
    { clave: 'editar', texto: 'Editar', icono: 'editar' },
    { clave: 'eliminar', texto: 'Eliminar', icono: 'eliminar', peligro: true },
  ];
  protected readonly filtrosBarra = computed<FiltroBarra[]>(() => [
    { clave: 'facultad', etiqueta: 'Facultad', valor: this.carreraFiltro(), todos: 0, textoTodos: 'Todas',
      opciones: this.catalogos.carreras().map((c) => ({ valor: c.id, texto: c.nombre })) },
    { clave: 'materia', etiqueta: 'Materia', valor: this.materiaFiltro(), todos: 0, textoTodos: 'Todas',
      opciones: this.materiasOrdenadas().map((m) => ({ valor: m.id, texto: m.nombre })) },
    { clave: 'estado', etiqueta: 'Estado', valor: this.estado(), todos: '',
      opciones: [{ valor: 'activos', texto: 'Activos' }, { valor: 'inactivos', texto: 'Inactivos' }] },
  ]);

  /** Busca en nombre, carnet, correo, teléfono y materias; filtra por facultad, materia y estado */
  protected readonly filtrados = computed(() => {
    const texto = normalizar(this.busqueda().trim());
    const carrera = this.carreraFiltro();
    const materia = this.materiaFiltro();
    const estado = this.estado();
    return this.catalogos.docentes().filter((d) =>
      (!carrera || (d.docente_carreras ?? []).some((c) => c.carrera_id === carrera)) &&
      (!materia || (d.docente_materias ?? []).some((m) => m.materia_id === materia)) &&
      (!estado || d.activo === (estado === 'activos')) &&
      (!texto || normalizar(`${d.apellidos} ${d.nombres} ${d.nombres} ${d.apellidos} ${d.carnet ?? ''} ${d.correo ?? ''} ${d.telefono ?? ''} ${this.textoMaterias(d)}`)
        .includes(texto)));
  });
  protected readonly pagina = computed(() => paginar(this.filtrados(), this.numeroPagina(), this.porPagina()));

  constructor() {
    // Al buscar o filtrar se vuelve a la primera página
    effect(() => {
      this.busqueda();
      this.carreraFiltro();
      this.materiaFiltro();
      this.estado();
      this.numeroPagina.set(1);
    });
  }

  protected elegirFiltro(clave: string, valor: ValorFiltro): void {
    if (clave === 'facultad') this.carreraFiltro.set(Number(valor ?? 0));
    if (clave === 'materia') this.materiaFiltro.set(Number(valor ?? 0));
    if (clave === 'estado') this.estado.set(String(valor ?? ''));
  }

  protected limpiar(): void {
    this.busqueda.set('');
    this.carreraFiltro.set(0);
    this.materiaFiltro.set(0);
    this.estado.set('');
  }

  protected colorCarrera(id: number): string {
    return this.catalogos.mapaCarreras().get(id)?.color ?? '#64748b';
  }

  protected siglaCarrera(id: number): string {
    const c = this.catalogos.mapaCarreras().get(id);
    return c?.sigla || c?.nombre || '';
  }

  protected textoMaterias(d: Docente): string {
    return (d.docente_materias ?? []).map((m) => this.catalogos.mapaMaterias().get(m.materia_id)?.nombre).filter(Boolean).join(', ');
  }

  protected nuevo(): void {
    this.form.set(docenteNuevo());
  }

  protected editar(d: Docente): void {
    this.form.set(docenteAFormulario(d));
  }

  protected async eliminar(d: Docente): Promise<void> {
    if (!(await this.confirmacion.pedir({ titulo: '¿Eliminar este docente?', mensaje: `Se eliminará a ${d.apellidos} ${d.nombres}.`,
      consecuencias: ['Si tiene asignaciones, mejor desactívelo en lugar de eliminarlo.'], aceptar: 'Sí, eliminar docente' }))) return;
    try {
      await this.catalogos.eliminar('docentes', d.id);
      this.notificaciones.exito('Docente eliminado.');
    } catch (e) {
      this.notificaciones.error(e, 'No se pudo eliminar (¿tiene asignaciones?). Puedes marcarlo como inactivo');
    }
  }
}
