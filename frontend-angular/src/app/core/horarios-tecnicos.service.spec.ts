import { Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { ApiRaizService } from './api.service';
import { HorariosTecnicosService } from './horarios-tecnicos.service';

type Mock = ReturnType<typeof vi.fn>;

function servicio(api: { get?: Mock; post?: Mock; delete?: Mock }): HorariosTecnicosService {
  const inyector = Injector.create({
    providers: [{ provide: ApiRaizService, useValue: api }, HorariosTecnicosService],
    parent: TestBed.inject(Injector),
  });
  return inyector.get(HorariosTecnicosService);
}

describe('HorariosTecnicosService by academic module', () => {
  it('lists the modules with GET /horarios/periodos', async () => {
    const periodos = [{ id: 11, nombre: 'Módulo 11', fecha_inicio: '2026-10-29', fecha_fin: '2026-11-26', vigente: true }];
    const get = vi.fn().mockResolvedValue(periodos);
    expect(await servicio({ get }).periodos()).toEqual(periodos);
    expect(get).toHaveBeenCalledWith('/horarios/periodos');
  });

  it('lists the shifts and the coverage of one module by periodo_id', async () => {
    const get = vi.fn().mockResolvedValue([]);
    const s = servicio({ get });
    await s.listar(11);
    await s.cobertura(11);
    expect(get).toHaveBeenNthCalledWith(1, '/horarios', { periodo_id: 11 });
    expect(get).toHaveBeenNthCalledWith(2, '/horarios/cobertura', { periodo_id: 11 });
  });

  it('saves a batch keyed by periodo_id', async () => {
    const post = vi.fn().mockResolvedValue(undefined);
    const fila = {
      usuario_id: 3, dia_semana: 1, periodo_id: 11,
      hora_inicio1: '08:00', hora_fin1: '16:00', hora_inicio2: null, hora_fin2: null,
    };
    await servicio({ post }).guardarLote([fila]);
    expect(post).toHaveBeenCalledWith('/horarios/lote', { asignaciones: [fila] });
  });

  it('deletes one weekday of one module by periodo_id', async () => {
    const del = vi.fn().mockResolvedValue(undefined);
    await servicio({ delete: del }).borrarDia(3, 11, 6);
    expect(del).toHaveBeenCalledWith('/horarios?usuario_id=3&periodo_id=11&dia_semana=6');
  });
});
