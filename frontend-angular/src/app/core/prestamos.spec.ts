import { Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { sesionPrueba } from '../testing/sesion-prueba';
import { ApiService } from './api.service';
import { PrestamosService } from './prestamos.service';
import { avisoPrestamos, errorPrestamo, haceCuanto, ITEMS_PRESTAMO, quienTiene, textoItem } from './prestamos';

describe('préstamos del turno', () => {
  it('labels every item in Spanish, in the brief order', () => {
    expect(ITEMS_PRESTAMO.map((i) => i.texto)).toEqual(
      ['HDMI', 'VGA', 'Control de proyector', 'Control de aire', 'Adaptador', 'Extensión', 'Periférico', 'Otro']);
    expect(textoItem('control_aire', null)).toBe('Control de aire');
    expect(textoItem('otro', 'Puntero láser')).toBe('Puntero láser');
    expect(textoItem('otro', null)).toBe('Otro');
    expect(textoItem('hdmi', 'el largo')).toBe('HDMI · el largo');
  });

  it('says who has it: the docente, else the free-text name', () => {
    expect(quienTiene({ docente: { id: 1, nombre: 'Ana Pérez' }, solicitante: null })).toBe('Ana Pérez');
    expect(quienTiene({ docente: null, solicitante: 'Lic. Rojas' })).toBe('Lic. Rojas');
    expect(quienTiene({ docente: null, solicitante: null })).toBe('Sin nombre');
  });

  it('tells how long ago it was lent', () => {
    const ahora = new Date('2026-10-14T15:00:00-04:00');
    expect(haceCuanto('2026-10-14T14:59:40-04:00', ahora)).toBe('recién');
    expect(haceCuanto('2026-10-14T14:35:00-04:00', ahora)).toBe('hace 25 min');
    expect(haceCuanto('2026-10-14T12:50:00-04:00', ahora)).toBe('hace 2 h 10 min');
    expect(haceCuanto('2026-10-14T12:00:00-04:00', ahora)).toBe('hace 3 h');
    expect(haceCuanto('2026-10-13T09:00:00-04:00', ahora)).toBe('hace 1 día');
    expect(haceCuanto('2026-10-10T09:00:00-04:00', ahora)).toBe('hace 4 días');
  });

  it('warns at the cierre only when loans are open', () => {
    expect(avisoPrestamos(0)).toBe('');
    expect(avisoPrestamos(1)).toBe('Hay 1 préstamo sin devolver');
    expect(avisoPrestamos(3)).toBe('Hay 3 préstamos sin devolver');
  });

  it('validates the quick form', () => {
    const base = { ambiente_id: 5, item: 'hdmi' as const, docente_id: 7, solicitante: '', detalle: '' };
    expect(errorPrestamo(base)).toBeNull();
    expect(errorPrestamo({ ...base, ambiente_id: null })).toBe('Elige el laboratorio.');
    expect(errorPrestamo({ ...base, docente_id: null, solicitante: '  ' })).toBe('Elige al docente o escribe quién se lo lleva.');
    expect(errorPrestamo({ ...base, docente_id: null, solicitante: 'Juan' })).toBeNull();
    expect(errorPrestamo({ ...base, item: 'otro', detalle: ' ' })).toBe('Describe qué prestas.');
  });
});

describe('PrestamosService.listar', () => {
  it('asks open or every loan, optionally of one lab', async () => {
    sesionPrueba('Jefe', { mi_turno: 'ver' });
    const get = vi.fn().mockResolvedValue([]);
    const inyector = Injector.create({
      providers: [{ provide: ApiService, useValue: { get } }, PrestamosService],
      parent: TestBed.inject(Injector),
    });
    const s = inyector.get(PrestamosService);
    await s.listar({ abiertos: true, ambienteId: null });
    await s.listar({ abiertos: false, ambienteId: 5 });
    await s.abiertos();
    expect(get).toHaveBeenNthCalledWith(1, '/prestamos', { abiertos: true });
    expect(get).toHaveBeenNthCalledWith(2, '/prestamos', { ambiente_id: 5 });
    expect(get).toHaveBeenNthCalledWith(3, '/prestamos', { abiertos: true });
  });
});
