import { Component, input, output } from '@angular/core';
import { EstadoVacioComponent } from '../../compartido/estado-vacio.component';
import { AccionFila } from '../../compartido/acciones-fila';
import { AccionesFilaComponent } from '../../compartido/acciones-fila.component';
import { Ambiente, Software } from '../../core/modelos';
import { CLASE_LICENCIA, textoLicencia } from './software-filtros';

/**
 * Software catalogue table (presentational), like the Django "Catálogo" card:
 * name with tipo/categoria/version, esencial/docentes/inactivo tags, uso and
 * notas, licence, and the labs it is installed in (by code).
 * Edit and delete buttons only when `puedeEditar`.
 */
@Component({
  selector: 'app-software-catalogo',
  imports: [EstadoVacioComponent, AccionesFilaComponent],
  template: `
    <div class="superficie-lista overflow-x-auto">
      <table class="tabla tabla-lista tabla-apilada">
        <thead>
          <tr>
            <th scope="col">Nombre</th>
            <th scope="col">Licencia</th>
            <th scope="col">En laboratorios</th>
            @if (puedeEditar()) { <th scope="col"><span class="sr-only">Acciones</span></th> }
          </tr>
        </thead>
        <tbody>
          @for (s of software(); track s.id) {
            <tr [class.opacity-60]="!s.activo">
              <td>
                <p class="font-semibold">{{ s.nombre }} @if (s.version) { <span class="font-normal text-texto-3">{{ s.version }}</span> }</p>
                <p class="mt-0.5 flex flex-wrap items-center gap-1 text-xs">
                  <span class="chip bg-superficie-3 text-texto-2">{{ s.tipo === 'iso' ? 'ISO' : 'Programa' }}</span>
                  @if (s.categoria) { <span class="chip bg-superficie-2 text-texto-2">{{ s.categoria }}</span> }
                  @if (s.esencial) { <span class="chip bg-acento-suave text-acento-texto">esencial</span> }
                  @if (s.docentes) { <span class="chip bg-indigo-50 text-indigo-700">docentes</span> }
                  @if (!s.activo) { <span class="chip bg-superficie-3 text-texto-3">inactivo</span> }
                  @if (s.uso) { <span class="text-texto-3">{{ s.uso }}</span> }
                </p>
                @if (s.notas) { <p class="mt-0.5 text-xs text-texto-3">{{ s.notas }}</p> }
              </td>
              <td data-etiqueta="Licencia"><span class="chip" [class]="claseLicencia[s.licencia]">{{ textoLicencia(s.licencia) }}</span></td>
              <td data-etiqueta="En laboratorios">
                @if (s.ambientes.length) {
                  <span class="flex flex-wrap gap-1" [attr.aria-label]="s.ambientes.length + ' laboratorios: ' + codigos(s).join(', ')">
                    @for (c of codigos(s); track c) { <span class="rounded-[6px] bg-superficie-3 px-1.5 font-mono text-[11.5px] text-texto-2">{{ c }}</span> }
                  </span>
                } @else {
                  <span class="text-xs text-texto-3">Ningún lab</span>
                }
              </td>
              @if (puedeEditar()) {
                <td class="celda-acciones">
                  <app-acciones-fila [acciones]="acciones" [nombre]="s.nombre" (elegir)="$event === 'editar' ? editar.emit(s) : eliminar.emit(s)" />
                </td>
              }
            </tr>
          } @empty {
            <tr><td class="p-0" [attr.colspan]="puedeEditar() ? 4 : 3">
              @if (cargando()) {
                <p class="py-8 text-center text-sm text-texto-2">Cargando…</p>
              } @else {
                <app-estado-vacio titulo="Todavía no hay programas" icono="software"
                                  descripcion="Carga el primero para poder marcarlo en cada laboratorio y en cada PC."
                                  [accion]="puedeEditar() ? 'Agregar programa' : ''" (accionar)="agregar.emit()" />
              }
            </td></tr>
          }
        </tbody>
      </table>
    </div>
  `,
})
export class SoftwareCatalogoComponent {
  readonly software = input.required<Software[]>();
  /** To show each program's labs by code, in the labs' own order */
  readonly laboratorios = input<Ambiente[]>([]);
  readonly puedeEditar = input(false);
  /** First load in progress: the empty state waits */
  readonly cargando = input(false);
  readonly editar = output<Software>();
  /** "Agregar programa" from the empty state */
  readonly agregar = output<void>();
  readonly eliminar = output<Software>();

  /** Lab codes of a program, in the labs' order */
  protected codigos(s: Software): string[] {
    const ids = new Set(s.ambientes);
    return this.laboratorios().filter((l) => ids.has(l.id)).map((l) => l.codigo);
  }

  protected readonly claseLicencia = CLASE_LICENCIA;
  protected readonly textoLicencia = textoLicencia;
  protected readonly acciones: AccionFila[] = [
    { clave: 'editar', texto: 'Editar', icono: 'editar' },
    { clave: 'eliminar', texto: 'Eliminar', icono: 'eliminar', peligro: true },
  ];
}
