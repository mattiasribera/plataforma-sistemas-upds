import { Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { sesionPrueba } from '../testing/sesion-prueba';
import { ApiService } from './api.service';
import { SolicitudBaja } from './modelos';
import { OperacionService } from './operacion.service';

function servicio(get: ReturnType<typeof vi.fn>): OperacionService {
  sesionPrueba('Jefe', { atenciones_labs: 'editar' });
  const inyector = Injector.create({
    providers: [{ provide: ApiService, useValue: { get } }, OperacionService],
    parent: TestBed.inject(Injector),
  });
  return inyector.get(OperacionService);
}

const baja = (id: number, estado: SolicitudBaja['estado'], solicitado_en: string): SolicitudBaja => ({
  id, pc_id: id, atencion_id: null, motivo: 'Placa quemada', estado, solicitado_por: null, solicitado_en, respuesta: null,
});

describe('OperacionService.solicitudesBaja', () => {
  it('keeps asking the pending ones by default', async () => {
    const get = vi.fn().mockResolvedValue([]);
    await servicio(get).solicitudesBaja();
    expect(get).toHaveBeenCalledWith('/solicitudes-baja', { estado: 'pendiente' });
  });

  it('asks one decided state', async () => {
    const get = vi.fn().mockResolvedValue([]);
    await servicio(get).solicitudesBaja('rechazada');
    expect(get).toHaveBeenCalledWith('/solicitudes-baja', { estado: 'rechazada' });
  });

  it('merges every state for "todas", newest first', async () => {
    const get = vi.fn((_: string, q: { estado: string }) => Promise.resolve({
      pendiente: [baja(1, 'pendiente', '2026-10-10T10:00:00Z')],
      aprobada: [baja(2, 'aprobada', '2026-10-12T10:00:00Z')],
      rechazada: [baja(3, 'rechazada', '2026-10-11T10:00:00Z')],
    }[q.estado]));
    const lista = await servicio(get).solicitudesBaja('todas');
    expect(get).toHaveBeenCalledTimes(3);
    expect(lista.map((s) => s.id)).toEqual([2, 3, 1]);
  });
});
