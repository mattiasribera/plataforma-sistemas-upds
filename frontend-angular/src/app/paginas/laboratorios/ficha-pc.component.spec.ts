import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../core/auth.service';
import { ErrorSistema } from '../../core/errores';
import { FichaPcService } from '../../core/ficha-pc.service';
import { NotificacionesService } from '../../core/notificaciones.service';
import { PermisosService } from '../../core/permisos.service';
import { FichaPcComponent } from './ficha-pc.component';

/** An API error as the pages receive it, with the HTTP status the API answered */
function errorApi(mensaje: string, estado: number): ErrorSistema {
  return Object.assign(new ErrorSistema({ message: mensaje }), { estado });
}

async function estabilizar(fixture: ComponentFixture<FichaPcComponent>): Promise<void> {
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
}

async function montar(ficha: ReturnType<typeof vi.fn>) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [FichaPcComponent],
    providers: [
      provideRouter([]),
      { provide: FichaPcService, useValue: { ficha } },
      { provide: AuthService, useValue: { puedeOperar: () => false } },
      { provide: PermisosService, useValue: { puedeEditar: () => false } },
      { provide: NotificacionesService, useValue: { error: vi.fn(), exito: vi.fn(), aviso: vi.fn() } },
    ],
  });
  const fixture = TestBed.createComponent(FichaPcComponent);
  fixture.componentRef.setInput('ambiente', 'LAB-1');
  fixture.componentRef.setInput('pc', '7');
  await estabilizar(fixture);
  return { fixture, el: fixture.nativeElement as HTMLElement };
}

function botonReintentar(el: HTMLElement): HTMLButtonElement | undefined {
  return [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('Reintentar'));
}

describe('FichaPcComponent load states', () => {
  it('shows "no encontramos" only when the API answered 404', async () => {
    const { el } = await montar(vi.fn(() => Promise.reject(errorApi('No existe la PC', 404))));
    expect(el.textContent).toContain('No encontramos esta PC');
    expect(el.querySelector('[role="alert"]')).toBeNull();
  });

  it('shows the error with Reintentar on a network failure, not "no encontramos"', async () => {
    const { el } = await montar(vi.fn(() => Promise.reject(errorApi('No hay conexión con el servidor. Inténtalo de nuevo.', 0))));
    expect(el.textContent).not.toContain('No encontramos esta PC');
    expect(el.textContent).not.toContain('Cargando la ficha');
    const alerta = el.querySelector('[role="alert"]');
    expect(alerta?.textContent).toContain('No se pudo cargar la ficha');
    expect(alerta?.textContent).toContain('No hay conexión con el servidor.');
    expect(botonReintentar(el)).toBeDefined();
  });

  it('Reintentar loads the ficha again', async () => {
    const ficha = vi.fn(() => Promise.reject(errorApi('Error interno', 500)));
    const { fixture, el } = await montar(ficha);
    expect(ficha).toHaveBeenCalledTimes(1);
    botonReintentar(el)!.click();
    await estabilizar(fixture);
    expect(ficha).toHaveBeenCalledTimes(2);
    expect(ficha).toHaveBeenLastCalledWith(7, [], 1);
  });
});
