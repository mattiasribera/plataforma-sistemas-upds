import { Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { sesionPrueba } from '../testing/sesion-prueba';
import { ApiService } from './api.service';
import { ChecklistService, conteoRespuestas, RespuestaChecklist } from './checklist.service';

function servicio(get: ReturnType<typeof vi.fn>): ChecklistService {
  sesionPrueba('Jefe', { equipo: 'ver' });
  const inyector = Injector.create({
    providers: [{ provide: ApiService, useValue: { get } }, ChecklistService],
    parent: TestBed.inject(Injector),
  });
  return inyector.get(ChecklistService);
}

describe('ChecklistService history', () => {
  it('asks today by default and a past La Paz day when given', async () => {
    const get = vi.fn().mockResolvedValue([]);
    const s = servicio(get);
    await s.resumenTurno('M');
    await s.resumenTurno('T', '2026-10-10');
    expect(get).toHaveBeenNthCalledWith(1, '/lab-checklists', { turno: 'M' });
    expect(get).toHaveBeenNthCalledWith(2, '/lab-checklists', { turno: 'T', fecha: '2026-10-10' });
  });

  it('opens one checklist with GET /lab-checklists/{id}', async () => {
    const get = vi.fn().mockResolvedValue({ id: 9, respuestas: [] });
    await servicio(get).ver(9);
    expect(get).toHaveBeenCalledWith('/lab-checklists/9');
  });
});

describe('conteoRespuestas', () => {
  it('counts the fine points and the problems', () => {
    const r = (ok: boolean): RespuestaChecklist => ({ id: 1, item_id: 1, texto: 'x', ok, nota: null, atencion_id: null });
    expect(conteoRespuestas([r(true), r(false), r(true)])).toEqual({ ok: 2, problemas: 1 });
    expect(conteoRespuestas([])).toEqual({ ok: 0, problemas: 0 });
  });
});
