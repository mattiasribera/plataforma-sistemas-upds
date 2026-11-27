import { normalizar } from '../../compartido/buscador.component';
import { LicenciaSoftware, Software, TipoSoftware } from '../../core/modelos';

/** Every licencia with its Spanish label: ours plus upstream's script 48 values (migration 0046) */
export const LICENCIAS: readonly { valor: LicenciaSoftware; texto: string }[] = [
  { valor: 'gratuita', texto: 'Gratuita' },
  { valor: 'educativa', texto: 'Educativa' },
  { valor: 'mixta', texto: 'Mixta' },
  { valor: 'suscripcion', texto: 'Suscripción' },
  { valor: 'paga', texto: 'Paga' },
  { valor: 'comercial', texto: 'Comercial' },
  { valor: 'sin_licencia', texto: 'Sin licencia' },
  { valor: 'por_verificar', texto: 'Por verificar' },
];

export const TIPOS_SOFTWARE: readonly { valor: TipoSoftware; texto: string }[] = [
  { valor: 'programa', texto: 'Programa' },
  { valor: 'iso', texto: 'ISO / sistema operativo' },
];

/** Chip classes per licencia (semantic tokens only) */
export const CLASE_LICENCIA: Record<LicenciaSoftware, string> = {
  gratuita: 'bg-ok-fondo text-ok-texto',
  educativa: 'bg-acento-suave text-acento-texto',
  mixta: 'bg-acento-suave text-acento-texto',
  suscripcion: 'bg-atencion-fondo text-atencion-texto',
  paga: 'bg-atencion-fondo text-atencion-texto',
  comercial: 'bg-atencion-fondo text-atencion-texto',
  sin_licencia: 'bg-critico-fondo text-critico-texto',
  por_verificar: 'bg-superficie-3 text-texto-2',
};

export function textoLicencia(licencia: LicenciaSoftware): string {
  return LICENCIAS.find((l) => l.valor === licencia)?.texto ?? licencia;
}

export interface FiltroSoftware {
  /** Free text over name, categoria and uso (accent-insensitive) */
  texto: string;
  tipo: TipoSoftware | null;
  licencia: LicenciaSoftware | null;
}

/** Software of one categoria (the "Por laboratorio" tab) */
export interface GrupoSoftware {
  categoria: string;
  programas: Software[];
}

export const SIN_CATEGORIA = 'Sin categoría';

/** Groups by categoria, alphabetical (accent-insensitive) with "Sin categoría" last; names sorted inside */
export function agruparPorCategoria(lista: readonly Software[]): GrupoSoftware[] {
  const mapa = new Map<string, Software[]>();
  for (const s of lista) {
    const c = s.categoria?.trim() || SIN_CATEGORIA;
    mapa.set(c, [...(mapa.get(c) ?? []), s]);
  }
  const orden = (a: string, b: string) =>
    Number(a === SIN_CATEGORIA) - Number(b === SIN_CATEGORIA) || a.localeCompare(b, 'es', { sensitivity: 'base' });
  return [...mapa.keys()].sort(orden).map((categoria) => ({
    categoria,
    programas: mapa.get(categoria)!.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' })),
  }));
}

export function filtrarSoftware(lista: readonly Software[], f: FiltroSoftware): Software[] {
  const texto = normalizar(f.texto.trim());
  return lista.filter((s) =>
    (!f.tipo || s.tipo === f.tipo)
    && (!f.licencia || s.licencia === f.licencia)
    && (!texto || normalizar(`${s.nombre} ${s.categoria ?? ''} ${s.uso}`).includes(texto)));
}
