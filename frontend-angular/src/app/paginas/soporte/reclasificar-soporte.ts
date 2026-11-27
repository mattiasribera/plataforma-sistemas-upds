import type { ArbolJerarquia, AtencionSoporte } from '../../core/soporte.service';
import { DestinoSoporte, destinosDeArbol } from './selector-area-soporte.component';

/**
 * Pure rules of "Reclasificar área" (PATCH /api/atenciones/{id}/jerarquia, soporte_gestion
 * editar): the API takes one `area_id` and derives the dependencia, the sector and the legacy
 * `area_solicitante` from it, so the picker offers áreas only.
 */
export function areasReclasificables(arbol: ArbolJerarquia | null): DestinoSoporte[] {
  return destinosDeArbol(arbol).filter((d) => d.area_id !== null);
}

/** The row as the API leaves it after the change (the endpoint answers 204, no body) */
export function reclasificada(a: AtencionSoporte, arbol: ArbolJerarquia, areaId: number): AtencionSoporte {
  const area = arbol.areas.find((x) => x.id === areaId);
  if (!area) return a;
  const grupo = area.grupo_id ? arbol.grupos.find((g) => g.id === area.grupo_id) : undefined;
  const padre = arbol.padres.find((p) => p.id === area.grupo_padre_id);
  return {
    ...a,
    area_id: area.id,
    area_nombre: area.nombre,
    area_solicitante: area.nombre,
    grupo_id: area.grupo_id ?? null,
    grupo_nombre: grupo?.nombre ?? null,
    grupo_padre_id: area.grupo_padre_id,
    grupo_padre_nombre: padre?.nombre ?? null,
  };
}
