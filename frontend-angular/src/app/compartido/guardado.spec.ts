import { signal } from '@angular/core';
import { PAUSA_GUARDADO_MS, confirmarGuardado, estadoBoton, siguienteEstado } from './guardado';

describe('save confirmation', () => {
  afterEach(() => vi.useRealTimers());

  it('shows the saved state over the busy one', () => {
    expect(estadoBoton(false, false)).toBeNull();
    expect(estadoBoton(true, false)).toBe('guardando');
    expect(estadoBoton(true, true)).toBe('guardado');
    expect(estadoBoton(false, true)).toBe('guardado');
  });

  it('keeps the confirmation until the save fully ends (no spinner flash)', () => {
    expect(siguienteEstado(null, true, false)).toBe('guardando');
    expect(siguienteEstado('guardando', true, true)).toBe('guardado');
    expect(siguienteEstado('guardado', true, false)).toBe('guardado');
    expect(siguienteEstado('guardado', false, false)).toBeNull();
    expect(siguienteEstado(null, true, false)).toBe('guardando');
  });

  it('holds the saved state for a moment, then lets the form close', async () => {
    vi.useFakeTimers();
    const guardado = signal(false);
    let listo = false;
    const pausa = confirmarGuardado(guardado).then(() => (listo = true));
    expect(guardado()).toBe(true);
    await vi.advanceTimersByTimeAsync(PAUSA_GUARDADO_MS - 1);
    expect(listo).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await pausa;
    expect(listo).toBe(true);
    expect(guardado()).toBe(false);
  });
});
