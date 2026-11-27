import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import type { Perfil } from '../../core/modelos';
import { sesionPrueba } from '../../testing/sesion-prueba';
import { BandaVerComoComponent } from './banda-ver-como.component';

function banda(developer: boolean, rol: 'Decano' | 'Tecnico' | null, qa: boolean): HTMLElement {
  const auth = sesionPrueba('Tecnico', {});
  auth.perfil.update((p) => (p ? ({ ...p, es_developer: developer } as Perfil) : p));
  auth.verComo.set(rol);
  auth.modoQa.set(qa);
  const fixture = TestBed.createComponent(BandaVerComoComponent);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('"Ver como" banner', () => {
  it('QA mode says Modo QA, the role, read-only, and offers Salir', () => {
    const el = banda(true, 'Tecnico', true);
    const texto = el.querySelector('[data-banda="qa"]')?.textContent ?? '';
    expect(texto).toContain('Modo QA · viendo como Técnico · solo lectura');
    expect(texto).toContain('siguen siendo los tuyos');
    expect(el.querySelector('button')?.textContent?.trim()).toBe('Salir');
  });

  it('the UI-only view says the developer permissions stay on', () => {
    const el = banda(true, 'Decano', false);
    expect(el.querySelector('[data-banda="vista"]')?.textContent).toContain('Vista de Decano · tus permisos de developer siguen activos');
    expect(el.querySelector('[data-banda="qa"]')).toBeNull();
  });

  it('shows nothing without a choice or for an account that is not a developer', () => {
    expect(banda(true, null, false).textContent?.trim()).toBe('');
    expect(banda(false, 'Decano', true).textContent?.trim()).toBe('');
  });
});
