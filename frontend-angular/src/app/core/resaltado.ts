/** Pure helpers of the row highlight after a save (`appResaltar`, DESIGN.md §4 "Motion") */

/** How long a mark waits for its row to render (the list reloads after the save) */
export const VIDA_MARCA_MS = 5000;

export interface MarcaResaltado {
  lista: string;
  id: string | number;
  hasta: number;
}

/** What a row exposes to be matched: its id, several ids, or items with an id (a grouped row) */
export type IdFila = string | number | readonly (string | number | { id: string | number })[] | null | undefined;

export function nuevaMarca(lista: string, id: string | number, ahora: number): MarcaResaltado {
  return { lista, id, hasta: ahora + VIDA_MARCA_MS };
}

export function coincideId(fila: IdFila, id: string | number): boolean {
  if (fila === null || fila === undefined) return false;
  if (!Array.isArray(fila)) return String(fila) === String(id);
  return fila.some((x) => String(typeof x === 'object' ? x.id : x) === String(id));
}

export function debeResaltar(marca: MarcaResaltado | null, lista: string, fila: IdFila, ahora: number): boolean {
  return !!marca && marca.lista === lista && ahora <= marca.hasta && coincideId(fila, marca.id);
}
