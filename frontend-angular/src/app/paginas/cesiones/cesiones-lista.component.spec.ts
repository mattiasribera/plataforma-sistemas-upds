import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { AsignacionesService } from '../../core/asignaciones.service';
import { AuthService } from '../../core/auth.service';
import { CatalogosService } from '../../core/catalogos.service';
import { ConfirmacionService } from '../../core/confirmacion.service';
import { NotificacionesService } from '../../core/notificaciones.service';
import { OcupacionService } from '../../core/ocupacion.service';
import { PanelesService } from '../../core/paneles.service';
import { CesionesListaComponent } from './cesiones-lista.component';

const VACIO = 'No hay ambientes cedidos.';

/** Lets the mocked load settle (its promise chain runs outside Angular's pending tasks) and renders */
async function asentar(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  await new Promise((r) => setTimeout(r));
  fixture.detectChanges();
}

async function montar(listarCesiones: () => Promise<unknown>): Promise<{ fixture: ComponentFixture<CesionesListaComponent>; el: HTMLElement; listar: ReturnType<typeof vi.fn> }> {
  TestBed.resetTestingModule();
  const mock = vi.fn(listarCesiones);
  TestBed.configureTestingModule({
    imports: [CesionesListaComponent],
    providers: [
      { provide: AuthService, useValue: { puedeEditar: signal(true) } },
      { provide: CatalogosService, useValue: { codigoAmbiente: () => '' } },
      { provide: PanelesService, useValue: { cambios: signal(0), abrirCesion: vi.fn(), abrirAsignacion: vi.fn(), notificarCambio: vi.fn() } },
      { provide: AsignacionesService, useValue: { listarCesiones: mock } },
      { provide: OcupacionService, useValue: { cedidosPorReubicacion: () => Promise.resolve([]) } },
      { provide: NotificacionesService, useValue: { error: vi.fn(), exito: vi.fn() } },
      { provide: ConfirmacionService, useValue: { pedir: vi.fn() } },
    ],
  });
  const fixture = TestBed.createComponent(CesionesListaComponent);
  fixture.detectChanges();
  await asentar(fixture);
  return { fixture, el: fixture.nativeElement as HTMLElement, listar: mock };
}

describe('CesionesListaComponent load states', () => {
  it('while the first load runs it shows the skeleton, not the empty text', async () => {
    const { el } = await montar(() => new Promise(() => undefined));
    expect(el.querySelector('app-esqueleto [role="status"]')).not.toBeNull();
    expect(el.textContent).not.toContain(VACIO);
  });

  it('a failed load shows the error with retry, not the empty text; Reintentar loads again', async () => {
    const { fixture, el, listar } = await montar(() => Promise.reject(new Error('Sin conexión con el servidor')));
    const alerta = el.querySelector('app-estado-error [role="alert"]');
    expect(alerta?.textContent).toContain('Sin conexión con el servidor');
    expect(el.textContent).not.toContain(VACIO);
    (alerta?.querySelector('button') as HTMLButtonElement).click();
    await asentar(fixture);
    expect(listar).toHaveBeenCalledTimes(2);
  });

  it('a load that returns no rows shows the existing empty text', async () => {
    const { el } = await montar(() => Promise.resolve([]));
    expect(el.textContent).toContain(VACIO);
    expect(el.querySelector('app-esqueleto')).toBeNull();
    expect(el.querySelector('app-estado-error')).toBeNull();
  });
});
