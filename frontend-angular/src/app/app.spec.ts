import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './app';
import { DEMO_BUILD, DemoBuild } from './core/demo';

@Component({ template: `<p data-pagina>Página</p>` })
class PaginaPrueba {}

const BUILD_DEMO: DemoBuild = { activo: true, esperaMs: 2500, reintentos: 40, pausaMs: 3000, cuentaRegresivaS: 60 };

/** Mounts the root shell with one route whose guard waits like the cold-start session check */
function montar(build: DemoBuild) {
  let responder: (v: boolean) => void = () => undefined;
  const guardia = new Promise<boolean>((r) => (responder = r));
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [App],
    providers: [
      provideRouter([{ path: '', component: PaginaPrueba, canActivate: [() => guardia] }]),
      { provide: DEMO_BUILD, useValue: build },
    ],
  });
  const fixture = TestBed.createComponent(App);
  const elemento = fixture.nativeElement as HTMLElement;
  void TestBed.inject(Router).navigateByUrl('/');
  const avanzar = async (ms: number) => {
    await vi.advanceTimersByTimeAsync(ms);
    fixture.detectChanges();
  };
  return { fixture, elemento, avanzar, responder };
}

describe('App shell demo wake-up notice', () => {
  afterEach(() => vi.useRealTimers());

  it('shows the wake notice with its countdown while the first navigation waits past esperaMs, then hides it', async () => {
    vi.useFakeTimers();
    const m = montar(BUILD_DEMO);
    await m.avanzar(2000);
    expect(m.elemento.querySelector('[data-despertando]')).toBeNull();
    await m.avanzar(500);
    expect(m.elemento.querySelector('[data-despertando]')?.textContent).toContain('Despertando la demo');
    expect(m.elemento.querySelector('[data-cuenta-regresiva]')?.textContent).toContain('60 s');
    await m.avanzar(1000);
    expect(m.elemento.querySelector('[data-cuenta-regresiva]')?.textContent).toContain('59 s');
    m.responder(true);
    await m.avanzar(0);
    expect(m.elemento.querySelector('[data-despertando]')).toBeNull();
    expect(m.elemento.querySelector('[data-pagina]')).not.toBeNull();
  });

  it('never shows the notice when the first navigation is quick', async () => {
    vi.useFakeTimers();
    const m = montar(BUILD_DEMO);
    m.responder(true);
    await m.avanzar(10_000);
    expect(m.elemento.querySelector('[data-despertando]')).toBeNull();
    expect(m.elemento.querySelector('[data-pagina]')).not.toBeNull();
  });

  it('shows nothing outside a demo build, however long the first navigation waits', async () => {
    vi.useFakeTimers();
    const m = montar({ ...BUILD_DEMO, activo: false });
    await m.avanzar(120_000);
    expect(m.elemento.querySelector('[data-despertando]')).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
});
