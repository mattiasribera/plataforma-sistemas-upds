import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { ResaltarDirective } from '../compartido/resaltar.directive';
import { ResaltadoService } from '../core/resaltado.service';
import { BotonGuardarDirective } from './boton-guardar.directive';
import { confirmarGuardado } from './guardado';
import { FormsModule } from '@angular/forms';
import { ModuloPermiso } from '../core/permisos';
import { PermisosService } from '../core/permisos.service';
import { CatalogosService, TablaCatalogo } from '../core/catalogos.service';
import { NotificacionesService } from '../core/notificaciones.service';
import { IconoComponent } from './icono.component';
import { AccionFila } from './acciones-fila';
import { AccionesFilaComponent } from './acciones-fila.component';
import { BarraFiltrosComponent } from './barra-filtros.component';
import { FiltroBarra, ValorFiltro } from './barra-filtros';
import { ModalComponent } from './modal.component';
import { normalizar } from './buscador.component';
import { paginar, PaginadorComponent } from './paginador.component';
import { ConfirmacionService } from '../core/confirmacion.service';

/** Counter for per-instance ids */
let instancias = 0;

/** Definición de un campo del formulario */
export interface CampoCrud {
  clave: string;
  etiqueta: string;
  tipo: 'texto' | 'numero' | 'color' | 'select' | 'check' | 'fecha' | 'textarea';
  opciones?: { valor: string | number; texto: string }[];
  requerido?: boolean;
  /** Ocupa las dos columnas del formulario */
  completo?: boolean;
  /** No se puede cambiar al editar (ej. clave primaria) */
  soloAlCrear?: boolean;
  ayuda?: string;
}

/** Definición de una columna de la tabla */
export interface ColumnaCrud {
  clave: string;
  etiqueta: string;
  tipo?: 'texto' | 'color' | 'check' | 'chip';
  /** Texto a mostrar (por defecto el valor del campo) */
  formato?: (fila: Record<string, unknown>) => string;
}

/**
 * Tabla CRUD genérica para catálogos simples (carreras, materias, ambientes, feriados).
 * Lista con búsqueda y filtros propios de cada catálogo (`filtrosBarra`, barra compacta),
 * paginación + modal de alta/edición + eliminación.
 */
@Component({
  selector: 'app-crud-tabla',
  imports: [ResaltarDirective, BotonGuardarDirective, FormsModule, ModalComponent, IconoComponent, PaginadorComponent, BarraFiltrosComponent, AccionesFilaComponent],
  template: `
    <div class="mb-3 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 class="text-lg font-semibold">{{ titulo() }}</h2>
        @if (descripcion()) { <p class="text-sm text-texto-2">{{ descripcion() }}</p> }
      </div>
      @if (editable()) { <button class="btn-primario" (click)="nuevo()"><app-icono nombre="agregar" [tamano]="16" /> Nuevo</button> }
    </div>
    <app-barra-filtros [etiqueta]="'Filtros de ' + titulo()" [(busqueda)]="busqueda" [filtros]="filtrosBarra()"
                       (elegir)="elegirFiltro.emit($event)" (limpiar)="busqueda.set(''); limpiarFiltros.emit()" />

    <div class="superficie-lista overflow-x-auto">
      <table class="tabla tabla-lista tabla-apilada">
        <thead>
          <tr>
            @for (c of columnas(); track c.clave) {
              <th scope="col" [attr.aria-sort]="orden()?.clave === c.clave ? (orden()!.asc ? 'ascending' : 'descending') : null">
                <button type="button" class="inline-flex items-center gap-1 hover:text-texto" (click)="ordenarPor(c.clave)" [title]="'Ordenar por ' + c.etiqueta">
                  {{ c.etiqueta }}
                  @if (orden()?.clave === c.clave) { <app-icono [nombre]="orden()!.asc ? 'arriba' : 'abajo'" [tamano]="13" /> }
                </button>
              </th>
            }
            @if (editable()) { <th scope="col" class="w-36"><span class="sr-only">Acciones</span></th> }
          </tr>
        </thead>
        <tbody>
          @for (fila of pagina(); track fila[clavePrimaria()]) {
            <tr [appResaltar]="'catalogo-' + tabla()" [resaltarId]="$any(fila[clavePrimaria()])">
              @for (c of columnas(); track c.clave; let primera = $first) {
                <td [attr.data-etiqueta]="primera ? null : c.etiqueta" [class.font-semibold]="primera">
                  @switch (c.tipo) {
                    @case ('color') { <span class="inline-block h-4 w-8 rounded" [style.background]="fila[c.clave]"></span> }
                    @case ('check') { <span [class]="fila[c.clave] ? 'text-ok-texto' : 'text-texto-3'"><app-icono [nombre]="fila[c.clave] ? 'check' : 'cerrar'" [tamano]="16" /></span> }
                    @case ('chip') { <span class="chip bg-superficie-3 text-texto-2">{{ texto(fila, c) }}</span> }
                    @default { {{ texto(fila, c) }} }
                  }
                </td>
              }
              @if (editable()) {
                <td class="celda-acciones">
                  <app-acciones-fila [acciones]="acciones" [nombre]="texto(fila, columnas()[0])"
                                     (elegir)="$event === 'editar' ? editar(fila) : eliminar(fila)" />
                </td>
              }
            </tr>
          } @empty {
            <tr><td [attr.colspan]="columnas().length + 1" class="py-8 text-center text-texto-3">Sin registros.</td></tr>
          }
        </tbody>
      </table>
    </div>
    <app-paginador [total]="filtradas().length" [(pagina)]="numeroPagina" [(porPagina)]="porPagina" />

    <app-modal [abierto]="!!formulario()" [titulo]="editando() ? 'Editar' : 'Nuevo registro'" (cerrar)="formulario.set(null)">
      @if (formulario(); as f) {
        <form class="grid gap-3 sm:grid-cols-2" (ngSubmit)="guardar()" [id]="uid + '-form'">
          @for (campo of campos(); track campo.clave) {
            <div [class.sm:col-span-2]="campo.completo || campo.tipo === 'textarea'">
              @if (campo.tipo === 'check') {
                <label class="mt-5 flex items-center gap-2 text-sm">
                  <input type="checkbox" class="h-4 w-4 accent-marca-600" [(ngModel)]="f[campo.clave]" [name]="campo.clave"> {{ campo.etiqueta }}
                </label>
              } @else {
                <label class="etiqueta" [for]="uid + '-' + campo.clave">{{ campo.etiqueta }}{{ campo.requerido ? ' *' : '' }}</label>
                @switch (campo.tipo) {
                  @case ('select') {
                    <select class="campo" [id]="uid + '-' + campo.clave" [(ngModel)]="f[campo.clave]" [name]="campo.clave">
                      @for (o of campo.opciones ?? []; track o.valor) { <option [ngValue]="o.valor">{{ o.texto }}</option> }
                    </select>
                  }
                  @case ('numero') { <input type="number" class="campo" [id]="uid + '-' + campo.clave" [(ngModel)]="f[campo.clave]" [name]="campo.clave"> }
                  @case ('color') { <input type="color" [id]="uid + '-' + campo.clave" class="h-10 w-full cursor-pointer rounded-lg border border-slate-300" [(ngModel)]="f[campo.clave]" [name]="campo.clave"> }
                  @case ('fecha') { <input type="date" class="campo" [id]="uid + '-' + campo.clave" [(ngModel)]="f[campo.clave]" [name]="campo.clave" [disabled]="!!campo.soloAlCrear && editando()"> }
                  @case ('textarea') { <textarea maxlength="500" class="campo" [id]="uid + '-' + campo.clave" rows="3" [(ngModel)]="f[campo.clave]" [name]="campo.clave"></textarea> }
                  @default { <input maxlength="120" class="campo" [id]="uid + '-' + campo.clave" [(ngModel)]="f[campo.clave]" [name]="campo.clave" [disabled]="!!campo.soloAlCrear && editando()"> }
                }
                @if (campo.ayuda) { <p class="mt-1 text-xs text-slate-500">{{ campo.ayuda }}</p> }
              }
            </div>
          }
        </form>
      }
      <ng-container pie>
        <button class="btn-secundario" (click)="formulario.set(null)">Cancelar</button>
        <button class="btn-primario" type="submit" [attr.form]="uid + '-form'" [disabled]="guardando()" [appBotonGuardar]="guardando()" [guardado]="guardado()">Guardar</button>
      </ng-container>
    </app-modal>
  `,
})
export class CrudTablaComponent {
  private readonly confirmacion = inject(ConfirmacionService);
  private readonly permisos = inject(PermisosService);
  private readonly catalogos = inject(CatalogosService);
  private readonly notificaciones = inject(NotificacionesService);

  readonly titulo = input.required<string>();
  /** Per-instance prefix for field ids, so two tables on one page never share an id */
  protected readonly uid = `crud-${++instancias}`;
  readonly descripcion = input('');
  readonly tabla = input.required<TablaCatalogo>();
  /** Permission module whose `editar` level shows create/edit/delete (catalogues by default) */
  readonly modulo = input<ModuloPermiso>('catalogos');
  protected readonly editable = computed(() => this.permisos.puedeEditar(this.modulo()));
  protected readonly acciones: AccionFila[] = [
    { clave: 'editar', texto: 'Editar', icono: 'editar' },
    { clave: 'eliminar', texto: 'Eliminar', icono: 'eliminar', peligro: true },
  ];
  readonly filas = input.required<object[]>();
  readonly campos = input.required<CampoCrud[]>();
  readonly columnas = input.required<ColumnaCrud[]>();
  /** Catalogue-specific filters shown as popover buttons in the filter bar */
  readonly filtrosBarra = input<FiltroBarra[]>([]);
  readonly elegirFiltro = output<{ clave: string; valor: ValorFiltro }>();
  /** "Limpiar" in the bar: the page resets its own filters (the search clears here) */
  readonly limpiarFiltros = output<void>();
  readonly clavePrimaria = input('id');
  readonly valoresNuevos = input<Record<string, unknown>>({});
  /** Cambia cuando el catálogo cambia sus filtros: la tabla vuelve a la página 1 */
  readonly claveFiltros = input('');
  /** true = el catálogo usa su propio modal: la tabla solo avisa que se pidió crear o editar */
  readonly editorPropio = input(false);
  readonly pedirNuevo = output<void>();
  readonly pedirEditar = output<Record<string, unknown>>();

  protected readonly busqueda = signal('');
  protected readonly formulario = signal<Record<string, unknown> | null>(null);
  protected readonly editando = signal(false);
  private readonly resaltado = inject(ResaltadoService);
  protected readonly guardando = signal(false);
  /** The primary button shows "✓ Guardado" for a moment after a save (confirmarGuardado) */
  protected readonly guardado = signal(false);

  /** Columna por la que se ordena (null = el orden en que llegan) */
  protected readonly orden = signal<{ clave: string; asc: boolean } | null>(null);

  /** Filas que contienen el texto buscado en alguna columna, en el orden elegido */
  protected readonly filtradas = computed(() => {
    // Sin distinguir mayúsculas ni tildes ("matematica" encuentra "Matemática")
    const texto = normalizar(this.busqueda().trim());
    const filas = this.filas() as Record<string, unknown>[];
    const lista = texto ? filas.filter((f) => this.columnas().some((c) => normalizar(this.texto(f, c)).includes(texto))) : filas;
    const orden = this.orden();
    if (!orden) return lista;
    const signo = orden.asc ? 1 : -1;
    return [...lista].sort((a, b) => {
      const x = a[orden.clave];
      const y = b[orden.clave];
      if (typeof x === 'number' && typeof y === 'number') return (x - y) * signo;
      return String(x ?? '').localeCompare(String(y ?? ''), 'es', { numeric: true }) * signo;
    });
  });

  /** Primer clic: ascendente; segundo: descendente; tercero: sin orden */
  protected ordenarPor(clave: string): void {
    const actual = this.orden();
    if (actual?.clave !== clave) this.orden.set({ clave, asc: true });
    else if (actual.asc) this.orden.set({ clave, asc: false });
    else this.orden.set(null);
  }

  protected readonly numeroPagina = signal(1);
  protected readonly porPagina = signal(20);
  protected readonly pagina = computed(() => paginar(this.filtradas(), this.numeroPagina(), this.porPagina()));

  constructor() {
    // Al buscar o filtrar se vuelve a la primera página
    effect(() => {
      this.busqueda();
      this.claveFiltros();
      this.orden();
      this.numeroPagina.set(1);
    });
  }

  protected texto(fila: Record<string, unknown>, columna: ColumnaCrud): string {
    return columna.formato ? columna.formato(fila) : String(fila[columna.clave] ?? '');
  }

  protected nuevo(): void {
    if (this.editorPropio()) return this.pedirNuevo.emit();
    this.editando.set(false);
    this.formulario.set({ ...this.valoresNuevos() });
  }

  protected editar(fila: Record<string, unknown>): void {
    if (this.editorPropio()) return this.pedirEditar.emit(fila);
    this.editando.set(true);
    this.formulario.set({ ...fila });
  }

  /** Valida requeridos y guarda */
  protected async guardar(): Promise<void> {
    const datos = this.formulario();
    if (!datos) return;
    const faltan = this.campos().filter((c) => c.requerido && (datos[c.clave] === undefined || datos[c.clave] === null || String(datos[c.clave]).trim() === ''));
    if (faltan.length) {
      this.notificaciones.aviso(`Completa: ${faltan.map((c) => c.etiqueta).join(', ')}.`);
      return;
    }
    // Solo se envían los campos del formulario (más la clave)
    const fila: Record<string, unknown> = {};
    for (const c of this.campos()) {
      const valor = datos[c.clave];
      fila[c.clave] = typeof valor === 'string' ? valor.trim() || null : valor;
    }
    if (this.editando() && this.clavePrimaria() === 'id') fila['id'] = datos['id'];
    // Own key (e.g. a holiday's date): creating never overwrites an existing row
    const clave = this.clavePrimaria();
    if (!this.editando() && clave !== 'id' && this.filas().some((f) => (f as Record<string, unknown>)[clave] === fila[clave])) {
      this.notificaciones.aviso('Ya existe un registro con ese valor. Edítalo en la lista en vez de crear otro.');
      return;
    }
    this.guardando.set(true);
    try {
      const guardada = await this.catalogos.guardar(this.tabla(), fila, this.clavePrimaria());
      this.notificaciones.exito('Guardado.');
      await confirmarGuardado(this.guardado);
      this.formulario.set(null);
      this.resaltado.marcar('catalogo-' + this.tabla(), (guardada as Record<string, unknown>)[this.clavePrimaria()] as string | number | null);
    } catch (e) {
      this.notificaciones.error(e, 'No se guardó');
    } finally {
      this.guardando.set(false);
    }
  }

  protected async eliminar(fila: Record<string, unknown>): Promise<void> {
    if (!(await this.confirmacion.pedir({ titulo: '¿Eliminar este registro?', mensaje: 'Se borrará de la lista.' }))) return;
    try {
      await this.catalogos.eliminar(this.tabla(), fila[this.clavePrimaria()], this.clavePrimaria());
      this.notificaciones.exito('Eliminado.');
    } catch (e) {
      this.notificaciones.error(e, 'No se pudo eliminar');
    }
  }
}
