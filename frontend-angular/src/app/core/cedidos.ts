import { fechaCorta } from './fechas';
import { AsignacionHorario, Cesion, ClaseDesplazada, Ocupacion } from './modelos';

/**
 * Ceded labs (upstream script 42): a relocated class (it goes to another
 * lab/room because its own is taken) is shown like a cesión, "Ambiente cedido".
 * Pure helpers shared by the occupancy panels, the cesiones list and the
 * asignaciones list.
 */

/** Row of `GET /cedidos-por-reubicacion` (horarios.fn_cedidos_por_reubicacion) */
export interface CedidoPorReubicacion {
  reubicacion_id: number;
  asignacion_horario_id: number;
  asignacion_id: number;
  fecha: string;
  dia_semana: number;
  hora_inicio: string;
  hora_fin: string;
  /** Lab the class leaves */
  ambiente_id: number;
  docente: string;
  materia: string;
  /** Lab code or room it goes to; null = class suspended that day */
  destino: string | null;
  motivo: string;
  reserva_id: number | null;
  /** What occupies the lab in that slot */
  viene_titulo: string | null;
  viene_detalle: string | null;
}

/** Colour of a ceded lab (cesión or relocated class): semantic token, both themes */
export const COLOR_CEDIDA = 'var(--color-cedida)';

/** Tinted block background for any colour (hex or CSS variable) */
export function fondoBloque(color: string, oscuro: boolean): string {
  return `color-mix(in srgb, ${color} ${oscuro ? 22 : 12}%, transparent)`;
}

/** Short text of who ceded: "Cedido por Carrasco Alejandra (→ D04)" */
export function textoDesplazada(d: ClaseDesplazada): string {
  const lugar = d.destino ? ` (→ ${d.destino})` : d.suspendida ? ' (clase suspendida)' : '';
  return `Cedido por ${d.docente}${lugar}`;
}

/** Holder of a cesión, read from its detail ("Receptor · cedido por Titular (se va a C-29)") */
function desplazadaDeCesion(o: Ocupacion): ClaseDesplazada {
  const cedente = (o.detalle.split(' · ')[1] ?? '').replace('cedido por ', '');
  return {
    docente: cedente.replace(/\s*\(se va a .+\)$/, ''), materia: '',
    destino: cedente.match(/\(se va a (.+)\)$/)?.[1] ?? null, suspendida: false,
  };
}

/**
 * Adds to each occupancy who ceded its lab in that slot. A class taking a
 * relocated slot becomes 'cedida'; a cesión gets its holder. Returns copies.
 */
export function marcarCedidos(ocupaciones: readonly Ocupacion[], cedidos: readonly CedidoPorReubicacion[]): Ocupacion[] {
  return ocupaciones.map((o) => {
    if (o.origen === 'cesion') return { ...o, desplazadas: [desplazadaDeCesion(o)] };
    const desplazadas: ClaseDesplazada[] = cedidos
      .filter((r) => r.fecha === o.fecha && r.ambiente_id === o.ambiente_id && r.asignacion_horario_id !== o.asignacion_horario_id
        && r.hora_inicio < o.hora_fin && o.hora_inicio < r.hora_fin)
      .map((r) => ({ docente: r.docente, materia: r.materia, destino: r.destino, suspendida: r.destino === null }));
    if (!desplazadas.length) return o;
    return { ...o, desplazadas, estado: o.origen === 'clase' ? 'cedida' : o.estado };
  });
}

/** Days a class horario goes elsewhere (same day, start and destination) */
export interface GrupoReubicacion {
  dia: number;
  horaInicio: string;
  origenId: number;
  /** Lab code, room (text) or null when the class is suspended */
  destino: string | null;
  fechas: string[];
  motivo: string;
}

/** Groups the relocations of a class by horario and destination (from `desde` on, if given) */
export function agruparReubicaciones(horarios: readonly AsignacionHorario[], codigoAmbiente: (id: number) => string, desde?: string): GrupoReubicacion[] {
  const grupos = new Map<string, GrupoReubicacion>();
  const ordenados = [...horarios].sort((a, b) => a.dia_semana - b.dia_semana || a.hora_inicio.localeCompare(b.hora_inicio));
  for (const h of ordenados) {
    for (const r of [...(h.reubicaciones ?? [])].sort((a, b) => a.fecha.localeCompare(b.fecha))) {
      if (desde && r.fecha < desde) continue;
      const destino = r.ambiente_destino_id ? codigoAmbiente(r.ambiente_destino_id) : r.aula_destino;
      const clave = `${h.id}|${destino ?? ''}`;
      const grupo = grupos.get(clave) ?? { dia: h.dia_semana, horaInicio: h.hora_inicio, origenId: h.ambiente_id, destino, fechas: [], motivo: r.motivo };
      grupo.fechas.push(r.fecha);
      grupos.set(clave, grupo);
    }
  }
  return [...grupos.values()];
}

/** Short dates; when there are many, the first, the last and the count */
export function textoFechasCedidas(fechas: readonly string[]): string {
  if (fechas.length <= 4) return fechas.map(fechaCorta).join(', ');
  return `${fechaCorta(fechas[0])} … ${fechaCorta(fechas[fechas.length - 1])} (${fechas.length} días)`;
}

/** One row of the ceded-labs list: a cesión or a relocated class (same shape) */
export interface FilaCedido {
  clave: string;
  cesion: Cesion | null;
  /** Asignación of the class that leaves (to edit its relocated days) */
  asignacionId: number | null;
  seVa: string;
  seVaMateria: string;
  dia: number;
  horaInicio: string;
  horaFin: string;
  ambienteId: number;
  viene: string;
  vieneMateria: string;
  motivo: string;
  fechas: string[];
  aula: string | null;
  id: number;
}

/** Cesiones plus relocations, one row per relocated horario, destination and who comes */
export function filasCedidos(cesiones: readonly Cesion[], reubicaciones: readonly CedidoPorReubicacion[]): FilaCedido[] {
  const nombre = (p?: { apellidos?: string; nombres?: string } | null) => `${p?.apellidos ?? ''} ${p?.nombres ?? ''}`.trim();
  const filas: FilaCedido[] = cesiones.map((c) => ({
    clave: `S-${c.id}`, cesion: c, asignacionId: c.horario?.asignacion?.id ?? null,
    seVa: nombre(c.horario?.asignacion?.docente), seVaMateria: c.horario?.asignacion?.materia?.nombre ?? '',
    dia: c.horario?.dia_semana ?? 0, horaInicio: c.horario?.hora_inicio ?? '', horaFin: c.horario?.hora_fin ?? '',
    ambienteId: c.horario?.ambiente_id ?? 0, viene: nombre(c.receptor), vieneMateria: c.materia_receptor ?? '',
    motivo: c.motivo ?? '', fechas: (c.fechas ?? []).map((f) => f.fecha).sort(), aula: c.aula_destino, id: c.id,
  }));
  const grupos = new Map<string, FilaCedido>();
  for (const r of reubicaciones) {
    const clave = `R-${r.asignacion_horario_id}|${r.destino ?? ''}|${r.viene_titulo ?? ''}|${r.viene_detalle ?? ''}`;
    const fila = grupos.get(clave) ?? {
      clave, cesion: null, asignacionId: r.asignacion_id, seVa: r.docente, seVaMateria: r.materia,
      dia: r.dia_semana, horaInicio: r.hora_inicio, horaFin: r.hora_fin, ambienteId: r.ambiente_id,
      viene: r.viene_detalle?.split(' · ')[0] ?? '', vieneMateria: r.viene_titulo ?? '',
      motivo: r.motivo, fechas: [], aula: r.destino, id: r.reubicacion_id,
    };
    fila.fechas.push(r.fecha);
    fila.id = Math.max(fila.id, r.reubicacion_id);
    grupos.set(clave, fila);
  }
  for (const fila of grupos.values()) fila.fechas.sort();
  return [...filas, ...grupos.values()];
}
