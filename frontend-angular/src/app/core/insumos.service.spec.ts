import { Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { sesionPrueba } from '../testing/sesion-prueba';
import { ApiService } from './api.service';
import { InsumosService } from './insumos.service';

function servicio(get: ReturnType<typeof vi.fn>): InsumosService {
  sesionPrueba('Jefe', { inventario: 'ver' });
  const inyector = Injector.create({
    providers: [{ provide: ApiService, useValue: { get } }, InsumosService],
    parent: TestBed.inject(Injector),
  });
  return inyector.get(InsumosService);
}

const vacia = { items: [], total: 0, pagina: 1, por_pagina: 20 };

describe('InsumosService movimientos', () => {
  it('reads the global ledger from GET /insumos/movimientos with the given query', async () => {
    const get = vi.fn().mockResolvedValue(vacia);
    await servicio(get).movimientosGlobales({ tipo: 'salida', area_id: 3, pagina: 2, por_pagina: 50 });
    expect(get).toHaveBeenCalledWith('/insumos/movimientos', { tipo: 'salida', area_id: 3, pagina: 2, por_pagina: 50 });
  });

  it('sends the tipo and date filters of one insumo history only when set', async () => {
    const get = vi.fn().mockResolvedValue(vacia);
    const s = servicio(get);
    await s.movimientos(4, 1, 20);
    await s.movimientos(4, 2, 20, { tipo: 'entrada', desde: '2026-10-01', hasta: null });
    expect(get).toHaveBeenNthCalledWith(1, '/insumos/4/movimientos', { pagina: 1, por_pagina: 20 });
    expect(get).toHaveBeenNthCalledWith(2, '/insumos/4/movimientos', { pagina: 2, por_pagina: 20, tipo: 'entrada', desde: '2026-10-01' });
  });
});
