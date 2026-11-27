import { describe, expect, it } from 'vitest';
import { faseCarga } from './estado-carga';

describe('faseCarga: one rule for loading -> error -> empty -> data', () => {
  it('first load with nothing yet shows loading, never the empty state', () => {
    expect(faseCarga({ cargando: true, error: '', vacio: true })).toBe('cargando');
  });

  it('a failed load shows the error, never the empty state', () => {
    expect(faseCarga({ cargando: false, error: 'Sin conexión', vacio: true })).toBe('error');
  });

  it('a retry in progress shows loading again', () => {
    expect(faseCarga({ cargando: true, error: 'Sin conexión', vacio: true })).toBe('cargando');
  });

  it('a successful load with no rows shows the empty state', () => {
    expect(faseCarga({ cargando: false, error: '', vacio: true })).toBe('vacio');
  });

  it('a successful load with rows shows the data', () => {
    expect(faseCarga({ cargando: false, error: '', vacio: false })).toBe('datos');
  });

  it('a background refresh keeps the rows on screen instead of flashing a loader', () => {
    expect(faseCarga({ cargando: true, error: '', vacio: false })).toBe('datos');
  });

  it('a null error counts as no error', () => {
    expect(faseCarga({ cargando: false, error: null, vacio: false })).toBe('datos');
  });
});
