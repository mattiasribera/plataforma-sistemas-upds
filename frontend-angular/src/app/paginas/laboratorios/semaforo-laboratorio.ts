import { TipoAtencion, TurnoCodigo } from '../../core/modelos';

export type Semaforo = 'rojo' | 'amarillo' | 'verde';

/**
 * State of one lab from GET /tablero-laboratorios (ported from Django `lab_tablero_vista`):
 * red = lost objects in custody (not expired), yellow = a PC attended in the last 7 days,
 * PCs in maintenance/decommissioned or a pending decommission request, green = none of those.
 */
export interface EstadoLaboratorio {
  ambiente_id: number;
  codigo: string;
  nombre: string | null;
  color: string;
  estado: 'activo' | 'mantenimiento' | 'baja';
  total_pcs: number;
  pcs_operativas: number;
  pcs_inactivas: number;
  pcs_mantenimiento: number;
  pcs_baja: number;
  atenciones_7d: number;
  pcs_atendidas_7d: string[];
  objetos_en_custodia: number;
  objetos_vencidos: number;
  solicitudes_baja_pendientes: number;
  ultima: { id: number; creado_en: string; tipo: TipoAtencion; turno: TurnoCodigo; autor: string | null } | null;
  semaforo: Semaforo;
}

export const ORDEN_SEMAFORO: readonly Semaforo[] = ['rojo', 'amarillo', 'verde'];

/** Look of each traffic-light state (status tokens only) */
export const SEMAFOROS: Record<Semaforo, { texto: string; punto: string; chip: string; motivo: string }> = {
  rojo: { texto: 'Rojo', punto: 'bg-critico-punto', chip: 'bg-critico-fondo text-critico-texto', motivo: 'text-critico-texto' },
  amarillo: { texto: 'Amarillo', punto: 'bg-atencion-punto', chip: 'bg-atencion-fondo text-atencion-texto', motivo: 'text-atencion-texto' },
  verde: { texto: 'Verde', punto: 'bg-ok-punto', chip: 'bg-ok-fondo text-ok-texto', motivo: 'text-ok-texto' },
};

/** Short reasons behind the lab's colour, most serious first */
export function motivosSemaforo(e: EstadoLaboratorio): string[] {
  const motivos: string[] = [];
  if (e.objetos_en_custodia) motivos.push(`${e.objetos_en_custodia} objeto(s) en custodia`);
  if (e.pcs_atendidas_7d.length) motivos.push(`PCs atendidas en 7 días: ${e.pcs_atendidas_7d.join(', ')}`);
  if (e.pcs_mantenimiento) motivos.push(`${e.pcs_mantenimiento} PC(s) en mantenimiento`);
  if (e.pcs_baja) motivos.push(`${e.pcs_baja} PC(s) de baja`);
  if (e.solicitudes_baja_pendientes) motivos.push(`${e.solicitudes_baja_pendientes} solicitud(es) de baja pendiente(s)`);
  return motivos;
}
