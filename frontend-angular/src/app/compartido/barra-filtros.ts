/**
 * Pure model of the compact filter bar (`app-barra-filtros`, DESIGN.md §9.8):
 * popover filters, on/off toggles and the removable chips of the active filters.
 */

/** Value a filter option can hold (`null` usually means "all") */
export type ValorFiltro = string | number | boolean | null;

export interface OpcionFiltro {
  valor: ValorFiltro;
  texto: string;
}

/** A filter shown as a button "Tipo: Todos ▾" that opens a list of options */
export interface FiltroBarra {
  /** Identifier sent back in `elegir` / `quitar` */
  clave: string;
  etiqueta: string;
  opciones: readonly OpcionFiltro[];
  /** Current value */
  valor: ValorFiltro;
  /** Value that means "no filter" (default `null`, also `''`) */
  todos?: ValorFiltro;
  /** Text of the "no filter" option (default "Todos") */
  textoTodos?: string;
}

/** An on/off filter shown as a pressed button ("Archivados") */
export interface InterruptorBarra {
  clave: string;
  etiqueta: string;
  activo: boolean;
  /** Chip text while it is on (default: the label) */
  chip?: string;
  icono?: string;
}

/** One removable chip of an active filter */
export interface ChipFiltro {
  clave: string;
  texto: string;
}

/** Key of the chip produced by the text search */
export const CLAVE_BUSQUEDA = 'q';

const valorTodos = (f: FiltroBarra): ValorFiltro => f.todos ?? null;

/** True when the filter holds a value other than its "all" value */
export function filtroActivo(f: FiltroBarra): boolean {
  const todos = valorTodos(f);
  if (f.valor === todos) return false;
  // `null` and `''` both mean "no filter" unless the filter says otherwise
  if (f.todos === undefined && (f.valor === null || f.valor === '')) return false;
  return true;
}

/** Text of the current value ("Todos" when no filter is applied) */
export function textoValor(f: FiltroBarra): string {
  if (!filtroActivo(f)) return f.textoTodos ?? 'Todos';
  return f.opciones.find((o) => o.valor === f.valor)?.texto ?? String(f.valor);
}

/** Options of the popover: "Todos" first, then the filter's own options */
export function opcionesConTodos(f: FiltroBarra): OpcionFiltro[] {
  const todos = valorTodos(f);
  const propias = f.opciones.filter((o) => o.valor !== todos);
  return [{ valor: todos, texto: f.textoTodos ?? 'Todos' }, ...propias];
}

/**
 * Chips of the active filters in display order: the search text, the popover
 * filters, the toggles that are on, then the page's own extra chips.
 */
export function chipsActivos(
  busqueda: string,
  filtros: readonly FiltroBarra[] = [],
  interruptores: readonly InterruptorBarra[] = [],
  extra: readonly ChipFiltro[] = [],
): ChipFiltro[] {
  const chips: ChipFiltro[] = [];
  const texto = busqueda.trim();
  if (texto) chips.push({ clave: CLAVE_BUSQUEDA, texto: `“${texto}”` });
  for (const f of filtros) {
    if (filtroActivo(f)) chips.push({ clave: f.clave, texto: `${f.etiqueta}: ${textoValor(f)}` });
  }
  for (const i of interruptores) {
    if (i.activo) chips.push({ clave: i.clave, texto: i.chip ?? i.etiqueta });
  }
  return [...chips, ...extra];
}
