import { NgTemplateOutlet } from '@angular/common';
import { Component, input } from '@angular/core';
import { FechaPipe } from '../../compartido/fecha.pipe';
import { CambioCatalogo, TABLAS_AUDITADAS } from '../../core/auditoria-catalogos.service';

/** One line of the compact diff: `campo: antes → después` (one side for insert/delete) */
export interface CampoCambiado {
  campo: string;
  antes: string;
  despues: string;
}

const ACCIONES: Record<string, { texto: string; clase: string }> = {
  insert: { texto: 'Creó', clase: 'bg-emerald-100 text-emerald-800' },
  update: { texto: 'Editó', clase: 'bg-sky-100 text-sky-800' },
  delete: { texto: 'Borró', clase: 'bg-red-100 text-red-800' },
};

/** Max characters of a value in the diff (long texts like guide steps) */
const LARGO_VALOR = 80;

/** Readable value: "—" for empty, sí/no, JSON for lists/objects, long text cut */
export function textoValor(valor: unknown): string {
  if (valor === null || valor === undefined || valor === '') return '—';
  if (typeof valor === 'boolean') return valor ? 'sí' : 'no';
  const texto = typeof valor === 'object' ? JSON.stringify(valor) : String(valor);
  return texto.length > LARGO_VALOR ? `${texto.slice(0, LARGO_VALOR - 1)}…` : texto;
}

/**
 * Fields to show: every changed key for an update; for an insert or delete the
 * fields that had a value (ids of the row itself are already in "Registro").
 */
export function camposCambiados(f: CambioCatalogo): CampoCambiado[] {
  const claves = Object.keys(f.despues ?? f.antes ?? {});
  return claves
    .filter((c) => f.accion === 'update' || (c !== 'id' && textoValor((f.despues ?? f.antes)?.[c]) !== '—'))
    .map((c) => ({
      campo: c.replaceAll('_', ' '),
      antes: f.accion === 'insert' ? '' : textoValor(f.antes?.[c]),
      despues: f.accion === 'delete' ? '' : textoValor(f.despues?.[c]),
    }));
}

/**
 * Tabla de cambios de catálogos (presentacional): cuándo, quién, qué tabla y
 * registro, y un diff compacto de los campos. En el celular cada fila es una ficha.
 */
@Component({
  selector: 'app-auditoria-catalogos-tabla',
  imports: [FechaPipe, NgTemplateOutlet],
  template: `
    <div class="superficie-lista overflow-x-auto">
      <table class="tabla tabla-lista tabla-apilada">
        <thead>
          <tr><th scope="col">Cuándo</th><th scope="col">Quién</th><th scope="col">Acción</th><th scope="col">Catálogo</th><th scope="col">Cambios</th></tr>
        </thead>
        <tbody>
          @for (f of filas(); track f.id) {
            <tr class="align-top">
              <td class="whitespace-nowrap font-mono text-xs text-texto-2">{{ f.creado_en | fecha: 'fechaHora' }}</td>
              <td data-etiqueta="Quién">{{ f.actor_nombre || 'Sistema' }}</td>
              <td data-etiqueta="Acción"><span class="chip" [class]="accion(f).clase">{{ accion(f).texto }}</span></td>
              <td data-etiqueta="Catálogo">
                <span>{{ tabla(f.tabla) }}
                  <span class="block text-xs text-texto-3">{{ f.etiqueta || 'Registro' }} · #{{ f.registro }}</span></span>
              </td>
              <td data-etiqueta="Cambios"><ng-container *ngTemplateOutlet="diff; context: { $implicit: f }" /></td>
            </tr>
          }
        </tbody>
      </table>
    </div>

    <!-- Compact diff: campo: antes → después (struck old value, new value in green) -->
    <ng-template #diff let-f>
      <ul class="space-y-0.5 text-xs">
        @for (c of campos(f); track c.campo) {
          <li class="break-words">
            <span class="font-medium text-slate-700">{{ c.campo }}:</span>{{ " " }}
            @if (c.antes) { <span class="text-red-700 line-through decoration-red-300">{{ c.antes }}</span> }
            @if (c.antes && c.despues) { <span class="text-slate-500" aria-label="cambió a"> → </span> }
            @if (c.despues) { <span class="text-emerald-800">{{ c.despues }}</span> }
          </li>
        } @empty { <li class="text-slate-500">—</li> }
      </ul>
    </ng-template>
  `,
})
export class AuditoriaCatalogosTablaComponent {
  readonly filas = input.required<CambioCatalogo[]>();

  protected tabla(clave: string): string {
    return TABLAS_AUDITADAS[clave] ?? clave;
  }

  protected accion(f: CambioCatalogo): { texto: string; clase: string } {
    return ACCIONES[f.accion] ?? { texto: f.accion, clase: 'bg-slate-100 text-slate-700' };
  }

  protected campos(f: CambioCatalogo): CampoCambiado[] {
    return camposCambiados(f);
  }
}
