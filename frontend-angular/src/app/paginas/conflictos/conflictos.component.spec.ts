import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../core/auth.service';
import { CatalogosService } from '../../core/catalogos.service';
import { ConfirmacionService } from '../../core/confirmacion.service';
import { ErrorSistema } from '../../core/errores';
import { NotificacionesService } from '../../core/notificaciones.service';
import { OcupacionService } from '../../core/ocupacion.service';
import { PanelesService } from '../../core/paneles.service';
import { ConflictosComponent } from './conflictos.component';

async function estabilizar(fixture: ComponentFixture<ConflictosComponent>): Promise<void> {
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
}

async function montar(conflictos: ReturnType<typeof vi.fn>) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [ConflictosComponent],
    providers: [
      { provide: OcupacionService, useValue: { conflictos, ocupaciones: vi.fn(() => Promise.resolve([])) } },
      { provide: PanelesService, useValue: { cambios: signal(0) } },
      { provide: CatalogosService, useValue: { codigoAmbiente: () => 'LAB' } },
      { provide: AuthService, useValue: {} },
      { provide: ConfirmacionService, useValue: {} },
      { provide: NotificacionesService, useValue: { error: vi.fn(), exito: vi.fn(), aviso: vi.fn() } },
    ],
  });
  const fixture = TestBed.createComponent(ConflictosComponent);
  await estabilizar(fixture);
  return { fixture, el: fixture.nativeElement as HTMLElement };
}

function botonReintentar(el: HTMLElement): HTMLButtonElement | undefined {
  return [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('Reintentar'));
}

describe('ConflictosComponent load states', () => {
  it('a rejected load shows the error with Reintentar instead of an empty page', async () => {
    const conflictos = vi.fn<() => Promise<unknown[]>>(() => Promise.reject(new ErrorSistema({ message: 'No hay conexión con el servidor. Inténtalo de nuevo.' })));
    const { fixture, el } = await montar(conflictos);
    const alerta = el.querySelector('[role="alert"]');
    expect(alerta?.textContent).toContain('No se pudieron cargar los conflictos');
    expect(alerta?.textContent).toContain('No hay conexión con el servidor.');
    expect(el.textContent).not.toContain('Sin conflictos');

    conflictos.mockImplementation(() => Promise.resolve([]));
    botonReintentar(el)!.click();
    await estabilizar(fixture);
    expect(conflictos).toHaveBeenCalledTimes(2);
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(el.textContent).toContain('Sin conflictos');
  });

  it('a successful empty load still shows "Sin conflictos"', async () => {
    const { el } = await montar(vi.fn(() => Promise.resolve([])));
    expect(el.textContent).toContain('Sin conflictos');
    expect(el.querySelector('[role="alert"]')).toBeNull();
  });
});
