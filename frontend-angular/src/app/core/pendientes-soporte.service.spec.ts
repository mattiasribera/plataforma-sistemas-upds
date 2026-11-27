import { Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { sesionPrueba } from '../testing/sesion-prueba';
import { ApiRaizService } from './api.service';
import type { MapaPermisos } from './permisos';
import { debeRefrescar, PendientesSoporteService, REFRESCO_MINIMO_MS } from './pendientes-soporte.service';

/** Service with a fake API that answers `filas` open tickets */
function servicio(permisos: MapaPermisos, filas = 3) {
  sesionPrueba('Tecnico', permisos);
  const get = vi.fn().mockResolvedValue(Array.from({ length: filas }, (_, i) => ({ id: i })));
  // A child injector: the test session already built the root one (real AuthService)
  const inyector = Injector.create({
    providers: [{ provide: ApiRaizService, useValue: { get } }, PendientesSoporteService],
    parent: TestBed.inject(Injector),
  });
  return { pendientes: inyector.get(PendientesSoporteService), get };
}

describe('refresh throttle of the pending badge', () => {
  it('reads on the first call, when forced, or once the minimum gap passed', () => {
    expect(debeRefrescar(null, 1000, false)).toBe(true);
    expect(debeRefrescar(1000, 1000 + REFRESCO_MINIMO_MS - 1, false)).toBe(false);
    expect(debeRefrescar(1000, 1000 + REFRESCO_MINIMO_MS, false)).toBe(true);
    expect(debeRefrescar(1000, 1001, true)).toBe(true);
  });
});

describe('PendientesSoporteService', () => {
  it('counts my open tickets', async () => {
    const { pendientes, get } = servicio({ soporte_atenciones: 'editar' });
    await pendientes.refrescar(true);
    expect(get).toHaveBeenCalledWith('/atenciones/pendientes', { asignado: 'me' });
    expect(pendientes.mias()).toBe(3);
  });

  it('does not read again inside the throttle unless forced', async () => {
    const { pendientes, get } = servicio({ soporte_atenciones: 'ver' });
    await pendientes.refrescar(false, 10_000);
    await pendientes.refrescar(false, 10_500);
    expect(get).toHaveBeenCalledTimes(1);
    await pendientes.refrescar(true, 10_600);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('never asks the API without access to Soporte and shows no badge', async () => {
    const { pendientes, get } = servicio({});
    await pendientes.refrescar(true);
    expect(get).not.toHaveBeenCalled();
    expect(pendientes.mias()).toBeNull();
  });

  it('keeps the last count when a read fails', async () => {
    const { pendientes, get } = servicio({ soporte_atenciones: 'ver' }, 2);
    await pendientes.refrescar(true);
    get.mockRejectedValueOnce(new Error('sin red'));
    await pendientes.refrescar(true);
    expect(pendientes.mias()).toBe(2);
  });

  it('takes the count from a list the page already has', () => {
    const { pendientes } = servicio({ soporte_atenciones: 'ver' });
    pendientes.fijar(5);
    expect(pendientes.mias()).toBe(5);
  });
});
