import { Component, input } from '@angular/core';
import { FechaPipe } from '../../compartido/fecha.pipe';
import { CambioAuditoria } from '../../core/auditoria.service';

/** Badge color per action (crear / editar / eliminar) */
const CLASE_ACCION: Record<string, string> = {
  crear: 'bg-emerald-100 text-emerald-700',
  editar: 'bg-sky-100 text-sky-700',
  eliminar: 'bg-red-100 text-red-700',
};

/**
 * Tabla de cambios de la auditoría (presentacional): cuándo, quién, acción,
 * entidad y detalle, en una sola superficie. En el celular cada fila se ve
 * como una ficha (`.tabla-apilada`).
 */
@Component({
  selector: 'app-auditoria-tabla',
  imports: [FechaPipe],
  template: `
    @if (filas().length) {
      <div class="superficie-lista overflow-x-auto">
        <table class="tabla tabla-lista tabla-apilada">
          <thead>
            <tr><th scope="col">Cuándo</th><th scope="col">Quién</th><th scope="col">Acción</th><th scope="col">Entidad</th><th scope="col">Detalle</th></tr>
          </thead>
          <tbody>
            @for (f of filas(); track f.id) {
              <tr>
                <td class="whitespace-nowrap font-mono text-xs text-texto-2">{{ f.fecha | fecha: 'fechaHora' }}</td>
                <td data-etiqueta="Quién">
                  <span>{{ f.usuario_nombre || f.usuario_email }}@if (f.es_developer) {<span class="font-medium text-acento-texto"> (developer)</span>}
                    <span class="block text-xs text-texto-3">{{ f.rol }}@if (f.entidad_id) { · #{{ f.entidad_id }} }</span></span>
                </td>
                <td data-etiqueta="Acción"><span class="chip" [class]="claseAccion(f.accion)">{{ f.accion }}</span></td>
                <td data-etiqueta="Entidad">{{ f.entidad }}</td>
                <td class="font-mono text-xs break-words text-texto-2" data-etiqueta="Detalle">{{ f.detalle || '—' }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    } @else {
      <div class="superficie-lista p-6 text-center text-sm text-texto-3">Sin cambios registrados todavía.</div>
    }
  `,
})
export class AuditoriaTablaComponent {
  readonly filas = input.required<CambioAuditoria[]>();

  protected claseAccion(accion: string): string {
    return CLASE_ACCION[accion] ?? 'bg-slate-100 text-slate-600';
  }
}
