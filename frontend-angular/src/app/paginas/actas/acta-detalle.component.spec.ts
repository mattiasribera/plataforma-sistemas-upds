import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { Acta, ActasService } from '../../core/actas.service';
import { AuthService } from '../../core/auth.service';
import { ConfirmacionService } from '../../core/confirmacion.service';
import { ErrorSistema } from '../../core/errores';
import { InsumosService } from '../../core/insumos.service';
import { JerarquiaService } from '../../core/jerarquia.service';
import { NotificacionesService } from '../../core/notificaciones.service';
import { PermisosService } from '../../core/permisos.service';
import { ActaDetalleComponent } from './acta-detalle.component';

/** An API error as the pages receive it, with the HTTP status the API answered */
function errorApi(mensaje: string, estado: number): ErrorSistema {
  return Object.assign(new ErrorSistema({ message: mensaje }), { estado });
}

const BORRADOR: Acta = {
  id: 3, tipo: 'entrega', numero: null, anio: null, area_id: 1, area_nombre: 'Rectorado', area_codigo: 'REC',
  receptor_nombre: 'Ana Pérez', receptor_ci: null, receptor_cargo: null, ubicacion_destino: null, emisor_id: 1,
  emisor_nombre: 'Sistemas', observaciones: null, estado: 'borrador', emitida_en: null, emitida_por: null,
  emitida_por_nombre: null, anulada_en: null, anulada_por: null, anulada_por_nombre: null, motivo_anulacion: null,
  firma_tipo: null, tiene_firma: false, created_at: '2026-11-01T10:00:00Z', updated_at: '2026-11-01T10:00:00Z',
  total_items: 0, items: [],
};

async function estabilizar(fixture: ComponentFixture<ActaDetalleComponent>): Promise<void> {
  fixture.detectChanges();
  await fixture.whenStable();
  // Let chained service promises (Promise.all in the form options) settle
  await new Promise((r) => setTimeout(r));
  fixture.detectChanges();
}

async function montar(servicio: Partial<Record<keyof ActasService, unknown>>, arbol = vi.fn<() => Promise<unknown[]>>(() => Promise.resolve([]))) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [ActaDetalleComponent],
    providers: [
      provideRouter([]),
      { provide: ActasService, useValue: { opcionesActivos: vi.fn(() => Promise.resolve([])), ...servicio } },
      { provide: JerarquiaService, useValue: { arbol } },
      { provide: InsumosService, useValue: { opciones: vi.fn(() => Promise.resolve([])) } },
      { provide: AuthService, useValue: { actuaComoJefe: () => false } },
      { provide: PermisosService, useValue: { puedeEditar: () => true } },
      { provide: ConfirmacionService, useValue: { confirmar: vi.fn(() => Promise.resolve(false)) } },
      { provide: NotificacionesService, useValue: { error: vi.fn(), exito: vi.fn(), aviso: vi.fn() } },
    ],
  });
  const fixture = TestBed.createComponent(ActaDetalleComponent);
  fixture.componentRef.setInput('id', '3');
  await estabilizar(fixture);
  return { fixture, el: fixture.nativeElement as HTMLElement };
}

function boton(el: HTMLElement, texto: string): HTMLButtonElement | undefined {
  return [...el.querySelectorAll('button')].find((b) => b.textContent?.includes(texto));
}

describe('ActaDetalleComponent load states', () => {
  it('a failed load leaves no "Cargando…" and shows the error with Reintentar', async () => {
    const ver = vi.fn(() => Promise.reject(errorApi('No hay conexión con el servidor. Inténtalo de nuevo.', 0)));
    const { fixture, el } = await montar({ ver });
    expect(el.textContent).not.toContain('Cargando…');
    expect(el.textContent).not.toContain('No encontramos esta acta');
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('No se pudo cargar el acta');

    boton(el, 'Reintentar')!.click();
    await estabilizar(fixture);
    expect(ver).toHaveBeenCalledTimes(2);
  });

  it('a 404 shows "no encontramos esta acta"', async () => {
    const { el } = await montar({ ver: vi.fn(() => Promise.reject(errorApi('No existe el acta', 404))) });
    expect(el.textContent).toContain('No encontramos esta acta');
    expect(el.querySelector('[role="alert"]')).toBeNull();
  });

  it('the edit form does not stay on "Cargando…" when its options fail to load', async () => {
    const arbol = vi.fn<() => Promise<unknown[]>>(() => Promise.reject(errorApi('Error interno', 500)));
    const { fixture, el } = await montar({ ver: vi.fn(() => Promise.resolve(BORRADOR)) }, arbol);
    boton(el, 'Editar')!.click();
    await estabilizar(fixture);
    expect(document.body.textContent).not.toContain('Cargando…');
    const alerta = document.querySelector('[role="alert"]');
    expect(alerta?.textContent).toContain('No se cargaron las áreas, activos o insumos');

    arbol.mockImplementation(() => Promise.resolve([]));
    boton(document.body, 'Reintentar')!.click();
    await estabilizar(fixture);
    expect(arbol).toHaveBeenCalledTimes(2);
  });
});
