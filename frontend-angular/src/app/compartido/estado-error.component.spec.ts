import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { EstadoErrorComponent } from './estado-error.component';

function montar(entradas: Record<string, unknown> = {}) {
  const fixture = TestBed.createComponent(EstadoErrorComponent);
  for (const [k, v] of Object.entries(entradas)) fixture.componentRef.setInput(k, v);
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement };
}

describe('EstadoErrorComponent', () => {
  it('is an alert with a default human title and the given detail', () => {
    const { el } = montar({ mensaje: 'No hay conexión con el servidor.' });
    const alerta = el.querySelector('[role="alert"]');
    expect(alerta?.textContent).toContain('No se pudieron cargar los datos');
    expect(alerta?.textContent).toContain('No hay conexión con el servidor.');
  });

  it('uses a custom title', () => {
    const { el } = montar({ titulo: 'No se pudo cargar la ficha' });
    expect(el.textContent).toContain('No se pudo cargar la ficha');
  });

  it('emits reintentar when the retry button is clicked', () => {
    const { fixture, el } = montar();
    const espia = vi.fn();
    fixture.componentInstance.reintentar.subscribe(espia);
    const boton = [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('Reintentar'));
    boton?.click();
    expect(espia).toHaveBeenCalledTimes(1);
  });

  it('disables the retry button while a retry is running', () => {
    const { el } = montar({ ocupado: true });
    const boton = el.querySelector('button');
    expect(boton?.disabled).toBe(true);
    expect(boton?.textContent).toContain('Reintentando…');
  });
});
