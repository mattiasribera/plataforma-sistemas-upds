import type { EstiloEstado } from '../../compartido/estado-chip.component';
import type { ObjetivoMantenimiento, PlanDatos, PlanMantenimiento, SemaforoMantenimiento } from '../../core/mantenimiento.service';

/**
 * Preventive maintenance (pure helpers, no Angular). Days and the semáforo come from the API
 * (La Paz date): verde > 7 days left, amarillo 0..7 (due today included), rojo overdue.
 */

export const SEMAFOROS: readonly SemaforoMantenimiento[] = ['rojo', 'amarillo', 'verde'];

/** Chip map for `app-estado-chip [mapa]` */
export const ESTILOS_SEMAFORO: Record<SemaforoMantenimiento, EstiloEstado> = {
  rojo: { etiqueta: 'Vencido', tono: 'error', icono: 'alerta' },
  amarillo: { etiqueta: 'Esta semana', tono: 'aviso' },
  verde: { etiqueta: 'Al día', tono: 'exito' },
};

export const OBJETIVOS: readonly { valor: ObjetivoMantenimiento; texto: string; modulo: 'laboratorios' | 'inventario' }[] = [
  { valor: 'laboratorio', texto: 'Laboratorios', modulo: 'laboratorios' },
  { valor: 'activo', texto: 'Activos de oficina', modulo: 'inventario' },
];

function dias(n: number): string {
  return `${n} ${n === 1 ? 'día' : 'días'}`;
}

export function textoFrecuencia(frecuencia: number): string {
  return frecuencia === 1 ? 'Cada día' : `Cada ${dias(frecuencia)}`;
}

/** "Último hace X días · Próximo en Y días" (never done, due today, overdue and paused variants) */
export function textoEstado(plan: PlanMantenimiento): string {
  const ultimo = plan.dias_desde === null ? 'Sin registros' : `Último hace ${dias(plan.dias_desde)}`;
  let proximo: string;
  if (!plan.activo) proximo = 'Pausado';
  else if (plan.dias_restantes > 0) proximo = `Próximo en ${dias(plan.dias_restantes)}`;
  else if (plan.dias_restantes === 0) proximo = 'Toca hoy';
  else proximo = `Vencido hace ${dias(-plan.dias_restantes)}`;
  return `${ultimo} · ${proximo}`;
}

/** Running plans per semáforo color (paused plans never warn) */
export function resumenSemaforo(planes: readonly PlanMantenimiento[]): Record<SemaforoMantenimiento, number> {
  const conteo: Record<SemaforoMantenimiento, number> = { rojo: 0, amarillo: 0, verde: 0 };
  for (const p of planes) if (p.activo) conteo[p.semaforo] += 1;
  return conteo;
}

/** Plan being written in the form */
export interface BorradorPlan {
  id: number | null;
  objetivo: ObjetivoMantenimiento;
  ambiente_id: number | null;
  activo_id: number | null;
  titulo: string;
  descripcion: string;
  frecuencia_dias: number | null;
  activo: boolean;
}

export function borradorNuevo(objetivo: ObjetivoMantenimiento, destino: number | null = null): BorradorPlan {
  return {
    id: null, objetivo, ambiente_id: objetivo === 'laboratorio' ? destino : null, activo_id: objetivo === 'activo' ? destino : null,
    titulo: '', descripcion: '', frecuencia_dias: 30, activo: true,
  };
}

export function borradorDe(plan: PlanMantenimiento): BorradorPlan {
  return {
    id: plan.id, objetivo: plan.objetivo, ambiente_id: plan.ambiente_id, activo_id: plan.activo_id, titulo: plan.titulo,
    descripcion: plan.descripcion ?? '', frecuencia_dias: plan.frecuencia_dias, activo: plan.activo,
  };
}

/** First problem of the draft in Spanish (same limits as the API), or null */
export function validarPlan(b: BorradorPlan): string | null {
  const titulo = b.titulo.trim();
  if (titulo.length < 2 || titulo.length > 120) return 'El título debe tener entre 2 y 120 caracteres.';
  if (b.objetivo === 'laboratorio' && !b.ambiente_id) return 'Elige el laboratorio.';
  if (b.objetivo === 'activo' && !b.activo_id) return 'Elige el activo.';
  const f = Number(b.frecuencia_dias);
  if (!Number.isInteger(f) || f < 1 || f > 730) return 'La frecuencia va de 1 a 730 días.';
  if (b.descripcion.trim().length > 500) return 'La descripción admite hasta 500 caracteres.';
  return null;
}

/** API payload: only the target of the plan's objetivo */
export function datosPlan(b: BorradorPlan): PlanDatos {
  return {
    objetivo: b.objetivo,
    ambiente_id: b.objetivo === 'laboratorio' ? b.ambiente_id : null,
    activo_id: b.objetivo === 'activo' ? b.activo_id : null,
    titulo: b.titulo.trim(),
    descripcion: b.descripcion.trim() || null,
    frecuencia_dias: Number(b.frecuencia_dias),
    activo: b.activo,
  };
}

/** Code of the plan's lab or asset */
export function codigoDestino(plan: PlanMantenimiento): string {
  return plan.ambiente_codigo ?? plan.activo_codigo ?? '—';
}
