import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { DEMO_BUILD, DemoBuild, despertarBackendDemo } from './demo';

const BUILD: DemoBuild = { activo: true, esperaMs: 0, reintentos: 0, pausaMs: 0, cuentaRegresivaS: 60 };

function preparar(build: DemoBuild): HttpTestingController {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting(), { provide: DEMO_BUILD, useValue: build }],
  });
  return TestBed.inject(HttpTestingController);
}

describe('despertarBackendDemo', () => {
  it('fires one GET to the public login config in a demo build without waiting for it', () => {
    const http = preparar(BUILD);
    const resultado = TestBed.runInInjectionContext(() => despertarBackendDemo());
    expect(resultado).toBeUndefined();
    const peticion = http.expectOne('/api/auth/config');
    expect(peticion.request.method).toBe('GET');
    peticion.flush({ google_client_id: '', google_habilitado: false });
    http.verify();
  });

  it('swallows a failed ping (the backend is still asleep)', () => {
    const http = preparar(BUILD);
    TestBed.runInInjectionContext(() => despertarBackendDemo());
    expect(() => http.expectOne('/api/auth/config').flush('', { status: 502, statusText: 'Bad Gateway' })).not.toThrow();
    http.verify();
  });

  it('sends nothing outside a demo build', () => {
    const http = preparar({ ...BUILD, activo: false });
    TestBed.runInInjectionContext(() => despertarBackendDemo());
    http.expectNone('/api/auth/config');
    http.verify();
  });
});

describe('DEMO_BUILD defaults', () => {
  it('polls about every 3 s for at least two minutes and estimates a one-minute wake-up', () => {
    TestBed.resetTestingModule();
    const build = TestBed.inject(DEMO_BUILD);
    expect(build.pausaMs).toBe(3000);
    expect(build.reintentos * build.pausaMs).toBeGreaterThanOrEqual(120_000);
    expect(build.cuentaRegresivaS).toBe(60);
  });
});
