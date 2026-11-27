import { environment } from '../../../environments/environment';
import { fechaActual, sumarDias } from '../../core/fechas';

/**
 * Today ('YYYY-MM-DD') in the university time zone. Not the device's local day: after midnight
 * in La Paz a device whose zone is behind it would still read the previous day.
 */
export function hoyDesempeno(): string {
  return fechaActual(environment.zonaHoraria);
}

/** The last `dias` days up to `hoy`, both included */
export function ultimosDias(dias: number, hoy = hoyDesempeno()): { desde: string; hasta: string } {
  return { desde: sumarDias(hoy, -(dias - 1)), hasta: hoy };
}
