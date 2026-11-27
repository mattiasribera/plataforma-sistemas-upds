import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import type { RolSoporte } from '../../core/modelos';
import type { MapaPermisos } from '../../core/permisos';
import { sesionPrueba } from '../../testing/sesion-prueba';
import { SugerenciasComponent } from './sugerencias.component';

/** Renders the page for a session with an empty mailbox and returns its text */
async function texto(role: RolSoporte, permisos: MapaPermisos): Promise<string> {
  sesionPrueba(role, permisos);
  const fixture = TestBed.createComponent(SugerenciasComponent);
  fixture.detectChanges();
  // The list request leaves after the API helper's own awaits
  await new Promise((r) => setTimeout(r));
  TestBed.inject(HttpTestingController).expectOne((pedido) => pedido.url.endsWith('/sugerencias')).flush([]);
  await fixture.whenStable();
  fixture.detectChanges();
  return (fixture.nativeElement as HTMLElement).textContent ?? '';
}

describe('SugerenciasComponent', () => {
  it('tells a non-manager that only they and the bosses see their suggestions', async () => {
    const t = await texto('Auxiliar', { sugerencias: 'ver' });
    expect(t).toContain('Solo ves las tuyas');
    expect(t).toContain('Todavía no enviaste sugerencias');
    expect(t).not.toContain('Las ve todo el equipo');
  });

  it('tells a manager they see the whole team', async () => {
    const t = await texto('Jefe', { sugerencias: 'editar' });
    expect(t).toContain('Ves las de todo el equipo');
    expect(t).toContain('Todavía no hay sugerencias');
  });
});
