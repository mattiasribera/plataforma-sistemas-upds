import { Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { sesionPrueba } from '../testing/sesion-prueba';
import { ApiRaizService } from './api.service';
import { filtrarSugerencias, Sugerencia, SugerenciasService } from './sugerencias.service';

const base: Sugerencia = { id: 1, usuario_id: 7, autor: 'Ana', texto: 'Más sillas', estado: 'pendiente', fecha: '2026-10-16T10:00:00' };
const lista: Sugerencia[] = [
  base,
  { ...base, id: 2, estado: 'revisada' },
  { ...base, id: 3, estado: 'descartada' },
  { ...base, id: 4, estado: 'pendiente' },
];

describe('filtrarSugerencias', () => {
  it('keeps every suggestion with "todas"', () => {
    expect(filtrarSugerencias(lista, 'todas').map((s) => s.id)).toEqual([1, 2, 3, 4]);
  });

  it('keeps only the chosen state', () => {
    expect(filtrarSugerencias(lista, 'pendiente').map((s) => s.id)).toEqual([1, 4]);
    expect(filtrarSugerencias(lista, 'revisada').map((s) => s.id)).toEqual([2]);
    expect(filtrarSugerencias(lista, 'descartada').map((s) => s.id)).toEqual([3]);
  });
});

describe('SugerenciasService', () => {
  it('changes the state with PATCH /sugerencias/{id}', async () => {
    sesionPrueba('Jefe', { sugerencias: 'editar' });
    const patch = vi.fn().mockResolvedValue({ ...base, estado: 'revisada' });
    const inyector = Injector.create({
      providers: [{ provide: ApiRaizService, useValue: { patch } }, SugerenciasService],
      parent: TestBed.inject(Injector),
    });
    const actualizada = await inyector.get(SugerenciasService).cambiarEstado(1, 'revisada');
    expect(patch).toHaveBeenCalledWith('/sugerencias/1', { estado: 'revisada' });
    expect(actualizada.estado).toBe('revisada');
  });
});
