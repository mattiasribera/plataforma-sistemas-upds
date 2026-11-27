import { Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { sesionPrueba } from '../testing/sesion-prueba';
import { ApiRaizService } from './api.service';
import { AuditoriaService } from './auditoria.service';

function servicio(get: ReturnType<typeof vi.fn>): AuditoriaService {
  sesionPrueba('Tecnico', { auditoria: 'ver' });
  const inyector = Injector.create({
    providers: [{ provide: ApiRaizService, useValue: { get } }, AuditoriaService],
    parent: TestBed.inject(Injector),
  });
  return inyector.get(AuditoriaService);
}

describe('AuditoriaService listar', () => {
  it('sends only the limit when no filter is set', async () => {
    const get = vi.fn().mockResolvedValue([]);
    await servicio(get).listar({ entidad: '', accion: '' });
    expect(get).toHaveBeenCalledWith('/auditoria', { limite: 200 });
  });

  it('never asks to include developer actions: they are always listed', async () => {
    const get = vi.fn().mockResolvedValue([]);
    await servicio(get).listar({ entidad: 'permisos', accion: 'editar' });
    expect(get).toHaveBeenCalledWith('/auditoria', { limite: 200, entidad: 'permisos', accion: 'editar' });
  });
});
