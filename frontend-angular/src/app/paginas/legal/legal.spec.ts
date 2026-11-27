import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Route } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { routes } from '../../app.routes';
import { PrivacidadComponent } from './privacidad.component';
import { TerminosComponent } from './terminos.component';

/** Top-level route by path (public pages must not live under the guarded layout) */
function rutaRaiz(path: string): Route | undefined {
  return routes.find((r) => r.path === path);
}

describe('public legal pages', () => {
  for (const path of ['privacidad', 'terminos']) {
    it(`/${path} is a top-level route with no guard, before the catch-all`, () => {
      const ruta = rutaRaiz(path);
      expect(ruta).toBeDefined();
      expect(ruta?.canActivate ?? []).toEqual([]);
      expect(ruta?.canMatch ?? []).toEqual([]);
      expect(routes.indexOf(ruta!)).toBeLessThan(routes.findIndex((r) => r.path === '**'));
    });
  }

  function montar<T>(componente: Type<T>): HTMLElement {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ imports: [componente], providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(componente);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  function enlaces(el: HTMLElement): string[] {
    return [...el.querySelectorAll('a')].map((a) => a.getAttribute('href') ?? '');
  }

  it('privacy page states the Google data and links back to login and terms', () => {
    const el = montar(PrivacidadComponent);
    expect(el.querySelector('h1')?.textContent).toContain('Política de privacidad');
    expect(el.textContent).toContain('nombre, correo');
    expect(el.textContent).toContain('2026-10-15');
    expect(enlaces(el)).toEqual(expect.arrayContaining(['/login', '/terminos']));
  });

  it('terms page states internal use and links back to login and privacy', () => {
    const el = montar(TerminosComponent);
    expect(el.querySelector('h1')?.textContent).toContain('Condiciones del servicio');
    expect(el.textContent).toContain('personal autorizado');
    expect(enlaces(el)).toEqual(expect.arrayContaining(['/login', '/privacidad']));
  });
});
