import type { WritableSignal } from '@angular/core';

/** How long a submit button shows "✓ Guardado" before the form closes or resets */
export const PAUSA_GUARDADO_MS = 900;

export type EstadoBoton = 'guardando' | 'guardado' | null;

/** What a save button shows: the confirmation wins over the busy state */
export function estadoBoton(guardando: boolean, guardado: boolean): EstadoBoton {
  if (guardado) return 'guardado';
  return guardando ? 'guardando' : null;
}

/**
 * Next state of a button: once saved it keeps "✓" while the form finishes (reload, close),
 * so the spinner does not flash back between the confirmation and the end of the save.
 */
export function siguienteEstado(previo: EstadoBoton, guardando: boolean, guardado: boolean): EstadoBoton {
  const estado = estadoBoton(guardando, guardado);
  return previo === 'guardado' && estado === 'guardando' ? 'guardado' : estado;
}

/**
 * Call right after a successful save and before closing or resetting the form:
 * the button bound to `guardado` shows "✓ Guardado" for a moment.
 */
export async function confirmarGuardado(guardado: WritableSignal<boolean>): Promise<void> {
  guardado.set(true);
  try {
    await new Promise<void>((listo) => setTimeout(listo, PAUSA_GUARDADO_MS));
  } finally {
    guardado.set(false);
  }
}
