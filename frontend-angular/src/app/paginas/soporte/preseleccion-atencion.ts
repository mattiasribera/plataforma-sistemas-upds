/**
 * `?activo_id=&area_id=` of Nueva atención (the office asset ficha sends them, feature
 * qr-acciones-movil). An id counts only when it is a positive integer that exists in the loaded
 * options; an asset without a valid área brings its own. Null when nothing is usable.
 */
export interface PreseleccionAtencion {
  activo_id: number | null;
  area_id: number | null;
}

function entero(valor: string | null | undefined): number | null {
  if (!valor || !/^[1-9]\d{0,9}$/.test(valor)) return null;
  return Number(valor);
}

export function preseleccionNuevaAtencion(
  activoParam: string | null | undefined,
  areaParam: string | null | undefined,
  destinos: readonly { area_id: number | null }[],
  activos: readonly { id: number; area_id: number }[] | null,
): PreseleccionAtencion | null {
  const areas = new Set(destinos.map((d) => d.area_id).filter((id): id is number => id !== null));
  const idActivo = entero(activoParam);
  const activo = idActivo === null ? undefined : activos?.find((a) => a.id === idActivo);
  const idArea = entero(areaParam);
  let area = idArea !== null && areas.has(idArea) ? idArea : null;
  if (area === null && activo && areas.has(activo.area_id)) area = activo.area_id;
  const resultado = { activo_id: activo?.id ?? null, area_id: area };
  return resultado.activo_id === null && resultado.area_id === null ? null : resultado;
}
