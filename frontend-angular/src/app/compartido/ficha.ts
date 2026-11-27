/**
 * Pure rules of the hover cards (`appFicha` + `app-ficha-flotante`): what a card
 * may load, how long a loaded card is reused and how a pointer opens it.
 */
import { ModuloPermiso } from '../core/permisos';

/** What a hover card describes: a Soporte user, an auxiliar perfil, a lab or a PC */
export type TipoFicha = 'tecnico' | 'auxiliar' | 'laboratorio' | 'pc';

/** A loaded card (and the list behind it) is reused for this long */
export const VIDA_CACHE_FICHA_MS = 60_000;
/** Mouse hover intent before the card opens */
export const ESPERA_APERTURA_MS = 300;
/** Grace period to move the mouse from the name into the card */
export const ESPERA_CIERRE_MS = 150;

/**
 * Modules the viewer needs (all of them) to see more than the name: the same
 * modules that guard the screens and endpoints the card reads from.
 */
export const MODULOS_FICHA: Record<TipoFicha, readonly ModuloPermiso[]> = {
  tecnico: ['soporte_atenciones'],
  auxiliar: ['equipo'],
  laboratorio: ['tablero', 'laboratorios'],
  pc: ['laboratorios'],
};

export function claveFicha(tipo: TipoFicha, id: string | number): string {
  return `${tipo}:${id}`;
}

export function cacheVigente(guardadoEn: number | undefined, ahora: number, vida = VIDA_CACHE_FICHA_MS): boolean {
  return guardadoEn !== undefined && ahora - guardadoEn < vida;
}

export function puedeVerFicha(tipo: TipoFicha, puedeVer: (modulo: ModuloPermiso) => boolean): boolean {
  return MODULOS_FICHA[tipo].every((m) => puedeVer(m));
}

export function idFichaValido(id: string | number | null | undefined): id is string | number {
  if (id === null || id === undefined) return false;
  return typeof id === 'number' ? Number.isFinite(id) : id.trim() !== '';
}

/** Touch and pen open the card on tap (and the tap does not navigate); the mouse uses hover */
export function abrePorToque(tipoPuntero: string): boolean {
  return tipoPuntero === 'touch' || tipoPuntero === 'pen';
}

export function textoEquipos(operativas: number, total: number): string {
  if (!total) return 'Sin PCs registradas';
  return total === 1 ? `${operativas} de 1 PC operativa` : `${operativas} de ${total} PCs operativas`;
}
