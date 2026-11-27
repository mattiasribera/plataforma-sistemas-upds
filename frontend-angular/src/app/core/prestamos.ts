import { TurnoCodigo } from './modelos';

/** Items an auxiliar lends during a shift (CHECK of `horarios.prestamos.item`) */
export type ItemPrestamo =
  | 'hdmi' | 'vga' | 'control_proyector' | 'control_aire' | 'adaptador' | 'extension' | 'periferico' | 'otro';

export const ITEMS_PRESTAMO: readonly { valor: ItemPrestamo; texto: string }[] = [
  { valor: 'hdmi', texto: 'HDMI' },
  { valor: 'vga', texto: 'VGA' },
  { valor: 'control_proyector', texto: 'Control de proyector' },
  { valor: 'control_aire', texto: 'Control de aire' },
  { valor: 'adaptador', texto: 'Adaptador' },
  { valor: 'extension', texto: 'Extensión' },
  { valor: 'periferico', texto: 'Periférico' },
  { valor: 'otro', texto: 'Otro' },
];

const TEXTO_ITEM = Object.fromEntries(ITEMS_PRESTAMO.map((i) => [i.valor, i.texto])) as Record<ItemPrestamo, string>;

/** A loan as `GET /prestamos` and `GET /mi-turno` (`prestamos_abiertos`) return it */
export interface Prestamo {
  id: number;
  ambiente_id: number;
  turno: TurnoCodigo;
  entregado_por: string | null;
  docente_id: number | null;
  solicitante: string | null;
  item: ItemPrestamo;
  detalle: string | null;
  estado: 'prestado' | 'devuelto';
  prestado_en: string;
  devuelto_en: string | null;
  recibido_por: string | null;
  ambiente: { codigo: string; nombre: string | null; color: string | null };
  docente: { id: number; nombre: string } | null;
  entrego: { nombre_completo: string } | null;
  recibio: { nombre_completo: string } | null;
}

/** Body of `POST /prestamos` */
export interface PrestamoNuevo {
  ambiente_id: number;
  item: ItemPrestamo;
  docente_id?: number | null;
  solicitante?: string | null;
  detalle?: string | null;
}

/** The quick form of Mi turno before it is sent */
export interface FormPrestamo {
  ambiente_id: number | null;
  item: ItemPrestamo;
  docente_id: number | null;
  solicitante: string;
  detalle: string;
}

/** 'HDMI', 'HDMI · detalle'; for "otro" the detail is the name */
export function textoItem(item: ItemPrestamo, detalle: string | null): string {
  const d = detalle?.trim();
  if (item === 'otro') return d || TEXTO_ITEM.otro;
  return d ? `${TEXTO_ITEM[item]} · ${d}` : TEXTO_ITEM[item];
}

/** Who has it: the docente, else the name written by hand */
export function quienTiene(p: Pick<Prestamo, 'docente' | 'solicitante'>): string {
  return p.docente?.nombre ?? (p.solicitante?.trim() || 'Sin nombre');
}

/** 'recién', 'hace 25 min', 'hace 2 h 10 min', 'hace 3 h', 'hace 4 días' */
export function haceCuanto(desde: string, ahora: Date): string {
  const minutos = Math.floor((ahora.getTime() - new Date(desde).getTime()) / 60_000);
  if (minutos < 1) return 'recién';
  if (minutos < 60) return `hace ${minutos} min`;
  const horas = Math.floor(minutos / 60);
  if (horas < 24) {
    const resto = minutos % 60;
    return resto ? `hace ${horas} h ${resto} min` : `hace ${horas} h`;
  }
  const dias = Math.floor(horas / 24);
  return `hace ${dias} ${dias === 1 ? 'día' : 'días'}`;
}

/** Non-blocking notice of Cerrar turno; '' when nothing is lent */
export function avisoPrestamos(abiertos: number): string {
  if (abiertos <= 0) return '';
  return abiertos === 1 ? 'Hay 1 préstamo sin devolver' : `Hay ${abiertos} préstamos sin devolver`;
}

/** Message for the first missing field of the quick form, or null when it can be sent */
export function errorPrestamo(f: FormPrestamo): string | null {
  if (f.ambiente_id === null) return 'Elige el laboratorio.';
  if (f.docente_id === null && !f.solicitante.trim()) return 'Elige al docente o escribe quién se lo lleva.';
  if (f.item === 'otro' && !f.detalle.trim()) return 'Describe qué prestas.';
  return null;
}

/** The body to send: trimmed, with only one way to name the borrower */
export function cuerpoPrestamo(f: FormPrestamo & { ambiente_id: number }): PrestamoNuevo {
  const detalle = f.detalle.trim();
  return {
    ambiente_id: f.ambiente_id,
    item: f.item,
    docente_id: f.docente_id,
    solicitante: f.docente_id === null ? f.solicitante.trim() : null,
    detalle: detalle || null,
  };
}
