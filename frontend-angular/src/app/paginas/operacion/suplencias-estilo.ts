import { EstadoSuplencia } from '../../core/suplencias';

/** Chip classes of each state (semantic tokens only) */
export const ESTILO_ESTADO_SUPLENCIA: Record<EstadoSuplencia, string> = {
  pendiente: 'bg-atencion-fondo text-atencion-texto',
  aprobada: 'bg-ok-fondo text-ok-texto',
  rechazada: 'bg-critico-fondo text-critico-texto',
  cancelada: 'bg-superficie-3 text-texto-2',
};
