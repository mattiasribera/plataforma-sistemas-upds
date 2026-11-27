import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../core/auth.service';
import { CatalogosService } from '../../core/catalogos.service';
import { ChecklistService } from '../../core/checklist.service';
import { ConfirmacionService } from '../../core/confirmacion.service';
import { Atencion } from '../../core/modelos';
import { NotificacionesService } from '../../core/notificaciones.service';
import { OperacionService } from '../../core/operacion.service';
import { PermisosService } from '../../core/permisos.service';
import { SoftwareService } from '../../core/software.service';
import { SoporteService } from '../../core/soporte.service';
import { AtencionesListaComponent } from './atenciones-lista.component';

const CONTADOR = /ticket\(s\) en \d+ registro\(s\)/;

const TICKET = {
  id: 1, turno_trabajo_id: null, ambiente_id: null, pc_id: null, docente_id: null, solicitante: null, tipo: 'preventivo', alcance: 'laboratorio',
  descripcion: 'Limpieza', solucion: null, lote: null, colaboradores: [], detalles: {}, prioridad: 2, estado: 'pendiente', auxiliar_id: null,
  creado_en: '2026-11-19T10:00:00', resuelto_por: null, resuelto_en: null, turno: 'manana', medio_solicitud: 'presencial',
} as unknown as Atencion;

/** A service whose every method returns `valor` (signals and plain getters alike) */
function servicio(valor: unknown, propios: Record<string, unknown> = {}): unknown {
  return new Proxy(propios, { get: (obj, clave: string) => (clave in obj ? obj[clave] : () => valor) });
}

/** Lets the mocked load settle (its promise chain runs outside Angular's pending tasks) and renders */
async function asentar(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  await new Promise((r) => setTimeout(r));
  fixture.detectChanges();
}

async function montar(listarAtenciones: () => Promise<Atencion[]>): Promise<HTMLElement> {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [AtencionesListaComponent],
    providers: [
      provideRouter([]),
      { provide: AuthService, useValue: servicio(false, { perfil: signal(null) }) },
      { provide: PermisosService, useValue: servicio(false) },
      { provide: CatalogosService, useValue: servicio([]) },
      { provide: OperacionService, useValue: servicio(Promise.resolve([]), { listarAtenciones: vi.fn(listarAtenciones) }) },
      { provide: SoftwareService, useValue: servicio(Promise.resolve([])) },
      { provide: ChecklistService, useValue: servicio(Promise.resolve([])) },
      { provide: SoporteService, useValue: servicio(Promise.resolve([])) },
      { provide: NotificacionesService, useValue: { error: vi.fn(), exito: vi.fn(), aviso: vi.fn() } },
      { provide: ConfirmacionService, useValue: { pedir: vi.fn(), actual: signal(null) } },
    ],
  });
  const fixture = TestBed.createComponent(AtencionesListaComponent);
  fixture.detectChanges();
  await asentar(fixture);
  return fixture.nativeElement as HTMLElement;
}

describe('AtencionesListaComponent ticket counter', () => {
  it('is absent while the first load runs (the skeleton shows)', async () => {
    const el = await montar(() => new Promise(() => undefined));
    expect(el.querySelector('app-esqueleto')).not.toBeNull();
    expect(el.textContent).not.toMatch(CONTADOR);
  });

  it('is absent when the load fails (only the error shows)', async () => {
    const el = await montar(() => Promise.reject(new Error('Sin conexión con el servidor')));
    expect(el.querySelector('app-estado-error [role="alert"]')?.textContent).toContain('Sin conexión con el servidor');
    expect(el.textContent).not.toMatch(CONTADOR);
  });

  it('shows the count when the list has tickets', async () => {
    const el = await montar(() => Promise.resolve([TICKET]));
    expect(el.textContent).toMatch(/1 ticket\(s\) en 1 registro\(s\)/);
  });
});
