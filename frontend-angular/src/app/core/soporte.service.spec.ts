import { Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { ApiRaizService } from './api.service';
import { parametrosPaginaSoporte, SoporteService } from './soporte.service';

function servicio(api: Record<string, unknown>) {
  const inyector = Injector.create({
    providers: [{ provide: ApiRaizService, useValue: api }, SoporteService],
    parent: TestBed.inject(Injector),
  });
  return inyector.get(SoporteService);
}

describe('SoporteService', () => {
  it('reclassifies an attention with PATCH /atenciones/{id}/jerarquia', async () => {
    const patch = vi.fn().mockResolvedValue(undefined);
    await servicio({ patch }).reclasificar(5, 100);
    expect(patch).toHaveBeenCalledWith('/atenciones/5/jerarquia', { area_id: 100 });
  });
});

describe('server-side pages of the Soporte list', () => {
  it('sends only the filters in use, trimming the search', () => {
    expect(parametrosPaginaSoporte({ q: '  ', categoria: '', mes: '', usuarioId: null }, 1, 50)).toEqual({ pagina: 1, por_pagina: 50 });
    expect(parametrosPaginaSoporte({ q: ' impresora ', categoria: 'Hardware', mes: '2026-10', usuarioId: 7 }, 3, 20)).toEqual({
      pagina: 3, por_pagina: 20, q: 'impresora', categoria: 'Hardware', mes: '2026-10', usuario_id: 7,
    });
  });

  it('reads one page with its total from GET /atenciones/pagina', async () => {
    const pagina = { items: [], total: 0, pagina: 2, por_pagina: 20, meses: [] };
    const get = vi.fn().mockResolvedValue(pagina);
    const filtro = { q: '', categoria: 'Software', mes: '', usuarioId: null };
    expect(await servicio({ get }).paginaAtenciones(filtro, 2, 20)).toBe(pagina);
    expect(get).toHaveBeenCalledWith('/atenciones/pagina', { pagina: 2, por_pagina: 20, categoria: 'Software' });
  });
});

describe('CSV import of Soporte attentions', () => {
  it('posts the file as multipart field "file" to /atenciones/import-csv', async () => {
    const postForm = vi.fn().mockResolvedValue({ registros_insertados: 1, errores: null });
    const archivo = new File(['a'], 'carga.csv', { type: 'text/csv' });
    expect(await servicio({ postForm }).importarCsv(archivo)).toEqual({ registros_insertados: 1, errores: null });
    const [ruta, form] = postForm.mock.calls[0] as [string, FormData];
    expect(ruta).toBe('/atenciones/import-csv');
    expect(form.get('file')).toBe(archivo);
  });
});
