import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NotificacionesService } from '../core/notificaciones.service';
import { NotificacionesComponent } from './notificaciones.component';

function montar(): { el: HTMLElement; servicio: NotificacionesService; render: () => void } {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ imports: [NotificacionesComponent] });
  const fixture = TestBed.createComponent(NotificacionesComponent);
  fixture.detectChanges();
  return { el: fixture.nativeElement as HTMLElement, servicio: TestBed.inject(NotificacionesService), render: () => fixture.detectChanges() };
}

describe('NotificacionesComponent screen-reader announcements', () => {
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it('an error toast renders inside role="alert", not inside the polite region', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { el, servicio, render } = montar();
    servicio.error(new Error('No se pudo guardar'));
    render();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('No se pudo guardar');
    expect(el.querySelector('[aria-live="polite"]')?.textContent ?? '').not.toContain('No se pudo guardar');
  });

  it('a success toast renders inside a polite live region, not inside role="alert"', () => {
    const { el, servicio, render } = montar();
    servicio.exito('Guardado correctamente');
    render();
    const polite = el.querySelector('[role="status"][aria-live="polite"]');
    expect(polite?.textContent).toContain('Guardado correctamente');
    expect(el.querySelector('[role="alert"]')?.textContent ?? '').not.toContain('Guardado correctamente');
  });

  it('both live regions exist before any toast, so the first message is announced', () => {
    const { el } = montar();
    expect(el.querySelector('[role="status"][aria-live="polite"]')).not.toBeNull();
    expect(el.querySelector('[role="alert"]')).not.toBeNull();
  });

  it('an error toast stays after 9 s and closes only from its close button; a success toast still closes by itself', () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { el, servicio, render } = montar();
    servicio.error(new Error('Sin conexión con el servidor'));
    servicio.exito('Listo');
    vi.advanceTimersByTime(60_000);
    render();
    expect(el.textContent).toContain('Sin conexión con el servidor');
    expect(el.textContent).not.toContain('Listo');
    const cerrar = el.querySelector<HTMLButtonElement>('[role="alert"] button[aria-label="Cerrar notificación"]');
    expect(cerrar).not.toBeNull();
    cerrar!.click();
    render();
    expect(el.textContent).not.toContain('Sin conexión con el servidor');
  });
});
