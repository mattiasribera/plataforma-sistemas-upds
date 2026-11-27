import type { EstiloEstado } from '../../compartido/estado-chip.component';

/**
 * Aging traffic light of pending Soporte tickets (feature semaforo-pendientes). Mirror of
 * `backend-fastapi/app/services/semaforo_pendientes.py`: keep both in sync.
 *
 * Age = minutes since the ticket was created. Per priority `[amarilloDesde, rojoDespuesDe]` in
 * hours: verde while age < amarilloDesde; amarillo while amarilloDesde ≤ age ≤ rojoDespuesDe;
 * rojo only above rojoDespuesDe. No (or unknown) priority behaves as Media.
 */

export type Semaforo = 'verde' | 'amarillo' | 'rojo';

export const UMBRALES_HORAS: Readonly<Record<1 | 2 | 3, readonly [number, number]>> = {
  1: [2, 4],
  2: [24, 48],
  3: [72, 120],
};

/** Chip of each color (`[estado]="semaforo" [mapa]="mapaSemaforo" [etiqueta]="textoEdad(...)"`) */
export const MAPA_SEMAFORO: Record<Semaforo, EstiloEstado> = {
  verde: { etiqueta: 'A tiempo', tono: 'exito' },
  amarillo: { etiqueta: 'Por vencer', tono: 'aviso' },
  rojo: { etiqueta: 'Vencida', tono: 'error', icono: 'alerta' },
};

const RANGO: Record<Semaforo, number> = { rojo: 0, amarillo: 1, verde: 2 };

export function semaforo(prioridad: number | null | undefined, minutos: number): Semaforo {
  const [desde, despues] = UMBRALES_HORAS[(prioridad as 1 | 2 | 3) in UMBRALES_HORAS ? (prioridad as 1 | 2 | 3) : 2];
  if (minutos < desde * 60) return 'verde';
  if (minutos <= despues * 60) return 'amarillo';
  return 'rojo';
}

/** The API age plus the whole minutes elapsed locally since it answered (no clock-skew issues) */
export function edadActual(edadApi: number, cargadoEn: number, ahora: number): number {
  return edadApi + Math.max(0, Math.floor((ahora - cargadoEn) / 60_000));
}

/** "hace 15 min", "hace 3 h", "hace 2 d" */
export function textoEdad(minutos: number): string {
  if (minutos < 1) return 'hace menos de 1 min';
  if (minutos < 60) return `hace ${minutos} min`;
  if (minutos < 24 * 60) return `hace ${Math.floor(minutos / 60)} h`;
  return `hace ${Math.floor(minutos / (24 * 60))} d`;
}

interface FilaSemaforo {
  id: number;
  prioridad: number | null;
}

/** Rojo, then amarillo, then verde; older first within a color, then by id. Returns a new array */
export function ordenarPorSemaforo<T extends FilaSemaforo>(filas: readonly T[], edad: (f: T) => number): T[] {
  return [...filas].sort((a, b) => {
    const ea = edad(a);
    const eb = edad(b);
    return RANGO[semaforo(a.prioridad, ea)] - RANGO[semaforo(b.prioridad, eb)] || eb - ea || a.id - b.id;
  });
}

/** "Solo vencidas": rojo rows only */
export function soloVencidas<T extends FilaSemaforo>(filas: readonly T[], edad: (f: T) => number): T[] {
  return filas.filter((f) => semaforo(f.prioridad, edad(f)) === 'rojo');
}
