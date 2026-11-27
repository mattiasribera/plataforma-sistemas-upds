import { describe, expect, it } from 'vitest';
import { preseleccionNuevaAtencion } from './preseleccion-atencion';

const DESTINOS = [{ area_id: null }, { area_id: 3 }, { area_id: 4 }];
const ACTIVOS = [{ id: 7, area_id: 3 }, { id: 8, area_id: 99 }];

describe('Nueva atención preselection from ?activo_id=&area_id=', () => {
  it('uses both ids when they exist in the loaded options', () => {
    expect(preseleccionNuevaAtencion('7', '3', DESTINOS, ACTIVOS)).toEqual({ activo_id: 7, area_id: 3 });
    expect(preseleccionNuevaAtencion('7', '4', DESTINOS, ACTIVOS)).toEqual({ activo_id: 7, area_id: 4 });
  });

  it('takes the asset área when the área is missing or unknown', () => {
    expect(preseleccionNuevaAtencion('7', null, DESTINOS, ACTIVOS)).toEqual({ activo_id: 7, area_id: 3 });
    expect(preseleccionNuevaAtencion('7', '55', DESTINOS, ACTIVOS)).toEqual({ activo_id: 7, area_id: 3 });
  });

  it('drops ids that do not exist or are not positive integers', () => {
    expect(preseleccionNuevaAtencion('8', null, DESTINOS, ACTIVOS)).toEqual({ activo_id: 8, area_id: null });
    expect(preseleccionNuevaAtencion('99', '4', DESTINOS, ACTIVOS)).toEqual({ activo_id: null, area_id: 4 });
    expect(preseleccionNuevaAtencion('abc', '-3', DESTINOS, ACTIVOS)).toBeNull();
    expect(preseleccionNuevaAtencion('7.5', '3e0', DESTINOS, ACTIVOS)).toBeNull();
    expect(preseleccionNuevaAtencion(null, null, DESTINOS, ACTIVOS)).toBeNull();
  });

  it('ignores the asset when the picker is not available (no options)', () => {
    expect(preseleccionNuevaAtencion('7', '3', DESTINOS, null)).toEqual({ activo_id: null, area_id: 3 });
  });
});
