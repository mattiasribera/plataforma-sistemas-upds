import { CATEGORIAS_SOPORTE } from '../../core/soporte.service';

/**
 * How a Soporte attention is told on screen: the medio, solicitante and category options with
 * their icons. Shared by Nueva atención (the tiles) and the ticket (the data row), so both say
 * "Administrativo" with the same briefcase instead of the stored code "ADM".
 */
export interface OpcionAtencion {
  valor: string;
  texto: string;
  icono: string;
}

/** In the order they show (two even columns) */
export const MEDIOS_ATENCION: readonly OpcionAtencion[] = [
  { valor: 'Interno', texto: 'Interno', icono: 'telefono' },
  { valor: 'Presencial', texto: 'Presencial', icono: 'docente' },
  { valor: 'WhatsApp', texto: 'WhatsApp', icono: 'chat' },
  { valor: 'E-ticket', texto: 'E-ticket', icono: 'ticket' },
];

export const SOLICITANTES_ATENCION: readonly OpcionAtencion[] = [
  { valor: 'ADM', texto: 'Administrativo', icono: 'maletin' },
  { valor: 'DOC', texto: 'Docente', icono: 'pizarra' },
  { valor: 'EST', texto: 'Estudiante', icono: 'defensa' },
  { valor: 'BEC', texto: 'Becario', icono: 'credencial' },
];

export const ICONO_CATEGORIA: Record<string, string> = {
  'Redes/Conectividad': 'wifi', 'Impresión': 'imprimir', 'Cuentas/Accesos': 'clave', 'Hardware': 'laboratorio',
  'Software': 'software', 'Audio/Video': 'video', 'Sistemas académicos': 'materia', 'Otros': 'masAcciones',
};

/** Most frequent first; "Otros" last */
export const ORDEN_CATEGORIAS = [
  'Redes/Conectividad', 'Impresión', 'Cuentas/Accesos', 'Hardware', 'Software', 'Audio/Video', 'Sistemas académicos', 'Otros',
].filter((c) => (CATEGORIAS_SOPORTE as readonly string[]).includes(c));

/** The option of a stored value; an unknown one (imported data) keeps its text and a neutral icon */
export function opcionAtencion(opciones: readonly OpcionAtencion[], valor: string): OpcionAtencion {
  return opciones.find((o) => o.valor === valor) ?? { valor, texto: valor, icono: 'info' };
}

/** Tint of each category's icon tile in the list (light and dark) */
const COLOR_CATEGORIA: Record<string, string> = {
  'Redes/Conectividad': 'bg-sky-100 text-sky-700 dark:bg-sky-400/15 dark:text-sky-300',
  'Impresión': 'bg-violet-100 text-violet-700 dark:bg-violet-400/15 dark:text-violet-300',
  'Cuentas/Accesos': 'bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300',
  'Hardware': 'bg-slate-200 text-slate-700 dark:bg-slate-400/15 dark:text-slate-300',
  'Software': 'bg-indigo-100 text-indigo-700 dark:bg-indigo-400/15 dark:text-indigo-300',
  'Audio/Video': 'bg-rose-100 text-rose-700 dark:bg-rose-400/15 dark:text-rose-300',
  'Sistemas académicos': 'bg-emerald-100 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300',
};

export function colorCategoria(categoria: string): string {
  return COLOR_CATEGORIA[categoria] ?? 'bg-superficie-3 text-texto-2';
}
