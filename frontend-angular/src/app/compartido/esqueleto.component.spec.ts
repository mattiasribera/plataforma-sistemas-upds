import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EsqueletoComponent } from './esqueleto.component';

function montar(entradas: Record<string, unknown> = {}) {
  const fixture = TestBed.createComponent(EsqueletoComponent);
  for (const [k, v] of Object.entries(entradas)) fixture.componentRef.setInput(k, v);
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement };
}

describe('EsqueletoComponent', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('announces loading to screen readers right away', () => {
    const { el } = montar();
    const estado = el.querySelector('[role="status"]');
    expect(estado?.getAttribute('aria-busy')).toBe('true');
    expect(estado?.textContent).toContain('Cargando…');
  });

  it('shows no placeholder blocks before the delay, so fast loads do not flicker', () => {
    const { el } = montar();
    expect(el.querySelectorAll('.esqueleto').length).toBe(0);
  });

  it('shows the placeholder blocks after the default 200 ms delay', () => {
    const { fixture, el } = montar();
    vi.advanceTimersByTime(200);
    fixture.detectChanges();
    expect(el.querySelectorAll('[data-pieza]').length).toBe(3);
  });

  it('draws as many pieces as asked, in the requested shape', () => {
    const { fixture, el } = montar({ forma: 'tarjetas', cantidad: 4, retardo: 0 });
    vi.advanceTimersByTime(0);
    fixture.detectChanges();
    const piezas = el.querySelectorAll('[data-pieza]');
    expect(piezas.length).toBe(4);
    expect(piezas[0].getAttribute('data-pieza')).toBe('tarjetas');
  });

  it('keeps the placeholder blocks hidden from screen readers', () => {
    const { fixture, el } = montar({ retardo: 0 });
    vi.advanceTimersByTime(0);
    fixture.detectChanges();
    expect(el.querySelector('[data-pieza]')?.closest('[aria-hidden="true"]')).not.toBeNull();
  });

  it('uses a custom label when given', () => {
    const { el } = montar({ etiqueta: 'Cargando inventario…' });
    expect(el.querySelector('[role="status"]')?.textContent).toContain('Cargando inventario…');
  });
});
