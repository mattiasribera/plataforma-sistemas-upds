import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmacionService } from '../../core/confirmacion.service';
import { InventarioService } from '../../core/inventario.service';
import { JerarquiaService } from '../../core/jerarquia.service';
import { NotificacionesService } from '../../core/notificaciones.service';
import { PermisosService } from '../../core/permisos.service';
import { InventarioComponent } from './inventario.component';

const VACIO = 'Aún no hay activos registrados';

/** Lets the mocked load settle (its promise chain runs outside Angular's pending tasks) and renders */
async function asentar(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  await new Promise((r) => setTimeout(r));
  fixture.detectChanges();
}

async function montar(listar: () => Promise<unknown>): Promise<{ fixture: ComponentFixture<InventarioComponent>; el: HTMLElement; listar: ReturnType<typeof vi.fn> }> {
  TestBed.resetTestingModule();
  const mock = vi.fn(listar);
  TestBed.configureTestingModule({
    imports: [InventarioComponent],
    providers: [
      provideRouter([]),
      { provide: InventarioService, useValue: { listar: mock } },
      { provide: JerarquiaService, useValue: { arbol: () => Promise.resolve([]) } },
      { provide: PermisosService, useValue: { puedeEditar: () => false } },
      { provide: NotificacionesService, useValue: { error: vi.fn(), exito: vi.fn() } },
      { provide: ConfirmacionService, useValue: { pedir: vi.fn() } },
    ],
  });
  const fixture = TestBed.createComponent(InventarioComponent);
  fixture.detectChanges();
  await asentar(fixture);
  return { fixture, el: fixture.nativeElement as HTMLElement, listar: mock };
}

describe('InventarioComponent load states', () => {
  it('while the first load runs it shows the skeleton, not the empty state', async () => {
    const { el } = await montar(() => new Promise(() => undefined));
    expect(el.querySelector('app-esqueleto [role="status"]')).not.toBeNull();
    expect(el.textContent).not.toContain(VACIO);
  });

  it('a failed load shows the error with retry, not the empty state; Reintentar loads again', async () => {
    const { fixture, el, listar } = await montar(() => Promise.reject(new Error('Sin conexión con el servidor')));
    const alerta = el.querySelector('app-estado-error [role="alert"]');
    expect(alerta?.textContent).toContain('Sin conexión con el servidor');
    expect(el.textContent).not.toContain(VACIO);
    (alerta?.querySelector('button') as HTMLButtonElement).click();
    await asentar(fixture);
    expect(listar).toHaveBeenCalledTimes(2);
  });

  it('a load that returns no rows shows the existing empty state', async () => {
    const { el } = await montar(() => Promise.resolve({ items: [], total: 0 }));
    expect(el.textContent).toContain(VACIO);
    expect(el.querySelector('app-esqueleto')).toBeNull();
    expect(el.querySelector('app-estado-error')).toBeNull();
  });
});
