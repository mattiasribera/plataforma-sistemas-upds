/**
 * Pure model of the row actions (`app-acciones-fila`, DESIGN.md §9.9): the first
 * visible action stays on the row, the rest go to the "⋯" menu.
 */
export interface AccionFila {
  /** Identifier sent back in `elegir` */
  clave: string;
  texto: string;
  icono?: string;
  /** Destructive action (red text in the menu) */
  peligro?: boolean;
  deshabilitada?: boolean;
  /** Tooltip, e.g. why it is disabled */
  titulo?: string;
  /** Not shown at all (permissions, state) */
  oculta?: boolean;
}

export interface RepartoAcciones {
  principal: AccionFila | null;
  menu: AccionFila[];
}

/** Splits the visible actions into the primary one and the menu */
export function repartirAcciones(acciones: readonly AccionFila[]): RepartoAcciones {
  const visibles = acciones.filter((a) => !a.oculta);
  return { principal: visibles[0] ?? null, menu: visibles.slice(1) };
}
