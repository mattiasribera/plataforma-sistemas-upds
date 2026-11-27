import { Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { ApiRaizService } from './api.service';
import { InicioSoporteService } from './inicio-soporte.service';
import { SoporteService } from './soporte.service';

/** Services over a fake API that answers `filas` for every GET */
function servicios(filas: unknown[]) {
  const get = vi.fn().mockResolvedValue(filas);
  const inyector = Injector.create({
    providers: [{ provide: ApiRaizService, useValue: { get } }, SoporteService, InicioSoporteService],
    parent: TestBed.inject(Injector),
  });
  return { soporte: inyector.get(SoporteService), inicio: inyector.get(InicioSoporteService), get };
}

const fila = (id: number, display_name: string) => ({
  id,
  display_name,
  role: 'Tecnico',
  estado_actual: 'disponible',
});

describe('Soporte user lists come from the backend as-is', () => {
  it('SoporteService.usuarios hides nobody by name (the backend already excludes inactive users)', async () => {
    const filas = [fila(1, 'Ana'), fila(2, 'Beto')];
    const { soporte, get } = servicios(filas);
    expect(await soporte.usuarios()).toEqual(filas);
    expect(get).toHaveBeenCalledWith('/usuarios', undefined);
  });

  it('InicioSoporteService.equipo groups every user the backend returns', async () => {
    const { inicio, get } = servicios([fila(1, 'Ana'), fila(2, 'Beto')]);
    const equipo = await inicio.equipo();
    expect(get).toHaveBeenCalledWith('/usuarios');
    expect(JSON.stringify(equipo)).toContain('Beto');
  });
});
