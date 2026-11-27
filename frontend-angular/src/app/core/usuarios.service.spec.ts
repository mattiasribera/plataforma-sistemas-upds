import { Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { sesionPrueba } from '../testing/sesion-prueba';
import { ApiRaizService, ApiService } from './api.service';
import { UsuariosService } from './usuarios.service';

describe('UsuariosService.guardarEspecialidad', () => {
  it('writes it through PATCH /api/usuarios/{usuario_id}/especialidad (usuarios editar)', async () => {
    sesionPrueba('Jefe', { usuarios: 'editar' });
    const patch = vi.fn().mockResolvedValue(undefined);
    const inyector = Injector.create({
      providers: [
        { provide: ApiService, useValue: {} },
        { provide: ApiRaizService, useValue: { patch } },
        UsuariosService,
      ],
      parent: TestBed.inject(Injector),
    });
    const servicio = inyector.get(UsuariosService);
    await servicio.guardarEspecialidad(12, 'Redes');
    await servicio.guardarEspecialidad(12, null);
    expect(patch).toHaveBeenNthCalledWith(1, '/usuarios/12/especialidad', { especialidad: 'Redes' });
    expect(patch).toHaveBeenNthCalledWith(2, '/usuarios/12/especialidad', { especialidad: null });
  });
});

describe('UsuariosService.alcance', () => {
  it('asks the API what the session may do on the users page', async () => {
    sesionPrueba('Encargado', { equipo: 'editar' });
    const respuesta = { alcance: 'encargado', roles_creables: ['auxiliar'], puede_desvincular_google: false };
    const get = vi.fn().mockResolvedValue(respuesta);
    const inyector = Injector.create({
      providers: [
        { provide: ApiService, useValue: { get } },
        { provide: ApiRaizService, useValue: {} },
        UsuariosService,
      ],
      parent: TestBed.inject(Injector),
    });
    expect(await inyector.get(UsuariosService).alcance()).toEqual(respuesta);
    expect(get).toHaveBeenCalledWith('/usuarios/alcance');
  });
});
