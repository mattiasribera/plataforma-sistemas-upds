import type { OpcionBuscador } from '../../compartido/buscador.component';
import type { OpcionActivo } from '../../core/inventario.service';
import type { UnidadInsumo } from '../../core/insumos.service';
import type { InsumoUsado } from '../../core/soporte.service';
import { NOMBRE_TIPO_ACTIVO } from '../inventario/inventario';
import { cantidadConUnidad } from '../inventario/insumos';

/** "código · tipo · marca modelo" of a picker option */
function titulo(o: OpcionActivo): string {
  const marcaModelo = [o.marca, o.modelo].filter(Boolean).join(' ');
  return [o.codigo_activo, NOMBRE_TIPO_ACTIVO[o.tipo] ?? o.tipo, marcaModelo].filter(Boolean).join(' · ');
}

/**
 * Office assets offered on a Soporte ticket: by default only the ones of the chosen área
 * (`verTodos` or no área shows every asset). The chosen asset always stays in the list, so a
 * ticket linked to an asset of another área still shows it.
 */
export function opcionesActivoSoporte(
  opciones: readonly OpcionActivo[], areaId: number | null, verTodos: boolean, seleccionado: number | null,
): OpcionBuscador[] {
  const todas = verTodos || areaId === null;
  return opciones
    .filter((o) => todas || o.area_id === areaId || o.id === seleccionado)
    .map((o) => ({
      id: o.id,
      texto: titulo(o),
      subtexto: [o.numero_serie ? `Serie ${o.numero_serie}` : '', o.area_nombre].filter(Boolean).join(' · '),
    }));
}

/** Label of a linked asset: its código when the picker list knows it, else the id */
export function textoActivo(activoId: number, activos: ReadonlyMap<number, OpcionActivo>): string {
  const o = activos.get(activoId);
  return o ? titulo(o) : `Activo #${activoId}`;
}

/** `activo_id` for PUT /api/atenciones/{id}: undefined keeps the link, null unlinks it */
export function cambioActivo(original: number | null, elegido: number | null): number | null | undefined {
  return elegido !== original ? elegido : undefined;
}

/** Chip text of the insumos a ticket used ("2 insumos"), or null when it used none */
export function resumenInsumos(usados: readonly InsumoUsado[] | undefined): string | null {
  const n = usados?.length ?? 0;
  if (!n) return null;
  return n === 1 ? '1 insumo' : `${n} insumos`;
}

/** One line per insumo: "1 × Tóner HP 85A", with the unit when it is not "unidad" */
export function detalleInsumos(usados: readonly InsumoUsado[]): string[] {
  return usados.map((u) => {
    const unidad = u.unidad === 'unidad' ? '' : ` (${cantidadConUnidad(u.cantidad, u.unidad as UnidadInsumo).split(' ')[1]})`;
    return `${u.cantidad} × ${u.nombre}${unidad}`;
  });
}
