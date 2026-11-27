import { aMinutos, hhmm } from '../../core/fechas';
import { EstadoVivoAmbiente, Ocupacion } from '../../core/modelos';
import { EstadoLaboratorio, motivosSemaforo, Semaforo } from '../laboratorios/semaforo-laboratorio';

/** What a lab is doing right now, from GET /estado-ambientes and today's GET /ocupaciones */
export type AhoraSala =
  /** A class, cesión or reserva is running: its title, detail and hours */
  | { ocupado: true; titulo: string; detalle: string | null; desde: string; hasta: string }
  /** Free: until the next occupation of today ('HH:MM'), or null = free for the rest of the day */
  | { ocupado: false; libreHasta: string | null; siguiente: string | null };

/** One tile of "Laboratorios ahora": semáforo (tablero) + what is happening now (occupancy) */
export interface SalaAhora {
  id: number;
  codigo: string;
  nombre: string | null;
  semaforo: Semaforo;
  motivos: string[];
  /** Ambiente estado: 'mantenimiento' labs say so on the tile */
  estado: EstadoLaboratorio['estado'];
  totalPcs: number;
  pcsOperativas: number;
  pcsMantenimiento: number;
  pcsInactivas: number;
  pcsBaja: number;
  /** Null when the occupancy read failed: the tile then claims nothing about classes */
  ahora: AhoraSala | null;
  ultima: EstadoLaboratorio['ultima'];
}

/** Look and words of each semáforo state on the Centro de control (status tokens only) */
export const ESTADOS_SALA: Record<Semaforo, { texto: string; punto: string; fondo: string; texto_tono: string }> = {
  rojo: { texto: 'Atender hoy', punto: 'bg-critico-punto', fondo: 'bg-critico-fondo', texto_tono: 'text-critico-texto' },
  amarillo: { texto: 'Revisar', punto: 'bg-atencion-punto', fondo: 'bg-atencion-fondo', texto_tono: 'text-atencion-texto' },
  verde: { texto: 'En orden', punto: 'bg-ok-punto', fondo: '', texto_tono: 'text-ok-texto' },
};

/**
 * Pure: what the lab is doing at `hora` ('HH:MM'). The running occupation comes from the
 * live state (same rule as `fn_estado_ambientes`); when free, the next occupation of today
 * that starts after `hora` gives "Libre hasta HH:MM".
 */
export function ahoraDeSala(vivo: EstadoVivoAmbiente | undefined, hoy: readonly Ocupacion[], hora: string): AhoraSala {
  if (vivo?.ocupado && vivo.hora_inicio && vivo.hora_fin) {
    return { ocupado: true, titulo: vivo.titulo ?? 'Ocupado', detalle: vivo.detalle, desde: hhmm(vivo.hora_inicio), hasta: hhmm(vivo.hora_fin) };
  }
  const ahora = aMinutos(hora);
  const siguiente = hoy
    .filter((o) => aMinutos(o.hora_inicio) > ahora)
    .sort((a, b) => aMinutos(a.hora_inicio) - aMinutos(b.hora_inicio))[0];
  return { ocupado: false, libreHasta: siguiente ? hhmm(siguiente.hora_inicio) : null, siguiente: siguiente?.titulo ?? null };
}

/**
 * Pure: one tile per lab of the tablero (every lab not dado de baja, in its own order), joined
 * with the live state and today's occupations. `vivos`/`hoy` null = that read failed.
 */
export function construirSalas(
  tablero: readonly EstadoLaboratorio[],
  vivos: readonly EstadoVivoAmbiente[] | null,
  hoy: readonly Ocupacion[] | null,
  hora: string,
): SalaAhora[] {
  const vivoPorId = new Map((vivos ?? []).map((v) => [v.ambiente_id, v]));
  const hoyPorId = new Map<number, Ocupacion[]>();
  for (const o of hoy ?? []) hoyPorId.set(o.ambiente_id, [...(hoyPorId.get(o.ambiente_id) ?? []), o]);
  return tablero.map((l) => ({
    id: l.ambiente_id,
    codigo: l.codigo,
    nombre: l.nombre,
    semaforo: l.semaforo,
    motivos: motivosSemaforo(l),
    estado: l.estado,
    totalPcs: l.total_pcs,
    pcsOperativas: l.pcs_operativas,
    pcsMantenimiento: l.pcs_mantenimiento,
    pcsInactivas: l.pcs_inactivas,
    pcsBaja: l.pcs_baja,
    ahora: vivos && hoy ? ahoraDeSala(vivoPorId.get(l.ambiente_id), hoyPorId.get(l.ambiente_id) ?? [], hora) : null,
    ultima: l.ultima,
  }));
}

/** Short line of the tile: the running class, or when the lab is free until */
export function lineaAhora(a: AhoraSala | null): string {
  if (!a) return '';
  if (a.ocupado) return a.titulo;
  return a.libreHasta ? `Libre hasta las ${a.libreHasta}` : 'Libre el resto del día';
}

/** Accessible name of a tile: code, name, state, what is happening, PCs */
export function etiquetaSala(s: SalaAhora): string {
  const partes = [`${s.codigo}${s.nombre ? ', ' + s.nombre : ''}`, `Estado: ${ESTADOS_SALA[s.semaforo].texto}`];
  if (s.ahora) partes.push(s.ahora.ocupado ? `En clase: ${s.ahora.titulo}, hasta las ${s.ahora.hasta}` : lineaAhora(s.ahora));
  if (s.totalPcs) partes.push(`${s.pcsOperativas} de ${s.totalPcs} PCs operativas`);
  return partes.join('. ');
}
