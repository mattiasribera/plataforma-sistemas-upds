import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { sesionPrueba } from '../../testing/sesion-prueba';
import { BandaDemoComponent } from './banda-demo.component';

function banda(demo: boolean): HTMLElement {
  const auth = sesionPrueba('Jefe', {});
  auth.modoDemo.set(demo);
  const fixture = TestBed.createComponent(BandaDemoComponent);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('Demo banner', () => {
  it('says the data resets every night in demo mode', () => {
    expect(banda(true).querySelector('[data-banda="demo"]')?.textContent?.trim()).toBe('Demo — los datos se reinician cada noche');
  });

  it('shows nothing outside demo mode', () => {
    expect(banda(false).textContent?.trim()).toBe('');
  });
});
