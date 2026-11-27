import { describe, expect, it } from 'vitest';
import {
  accionesPendiente, accionesTablaSoporte, MAPA_ORIGEN, MOTIVO_DEVOLUCION_MAX, motivoDevolucionValido, camposEstado, edadPendiente, editableEnSoporte, etiquetaPendiente, idResaltado, MAPA_PRIORIDAD,
  modoRegistro, prioridadPorDefecto, textoMotivo, textoRegistrar,
} from './pendientes-soporte';

describe('adaptive submit of "Nueva atención"', () => {
  it('stays solved while the solution has text or nothing was described yet', () => {
    expect(modoRegistro('PC no enciende', 'Cambio de fuente')).toBe('resuelta');
    expect(modoRegistro('', '')).toBe('resuelta');
    expect(modoRegistro('   ', '')).toBe('resuelta');
  });

  it('turns pending when there is a description and the solution is empty', () => {
    expect(modoRegistro('PC no enciende', '')).toBe('pendiente');
    expect(modoRegistro('PC no enciende', '   ')).toBe('pendiente');
  });

  it('labels the button by mode, and by the list size when there is a list', () => {
    expect(textoRegistrar(0, 'resuelta')).toBe('Registrar la atención');
    expect(textoRegistrar(0, 'pendiente')).toBe('Registrar como pendiente');
    expect(textoRegistrar(3, 'pendiente')).toBe('Registrar las 3 atenciones');
    expect(textoRegistrar(1, 'resuelta')).toBe('Registrar 1 atención');
  });

  it('defaults the priority to the area criticality, else Media', () => {
    expect(prioridadPorDefecto(1)).toBe(1);
    expect(prioridadPorDefecto(3)).toBe(3);
    expect(prioridadPorDefecto(null)).toBe(2);
    expect(prioridadPorDefecto(undefined)).toBe(2);
    expect(prioridadPorDefecto(7)).toBe(2);
  });

  it('builds the state fields of the batch row', () => {
    expect(camposEstado('resuelta', 1, 'repuesto')).toEqual({ estado: 'resuelta', prioridad: null, motivo_pendiente: null });
    expect(camposEstado('pendiente', 1, 'garantia')).toEqual({ estado: 'pendiente', prioridad: 1, motivo_pendiente: 'garantia', solucion: null });
    expect(camposEstado('pendiente', 2, null)).toEqual({ estado: 'pendiente', prioridad: 2, motivo_pendiente: null, solucion: null });
  });
});

describe('pending inbox rows', () => {
  it('says how old a ticket is in days', () => {
    expect(edadPendiente('2026-10-14', '2026-10-14')).toBe('Hoy');
    expect(edadPendiente('2026-10-13', '2026-10-14')).toBe('Ayer');
    expect(edadPendiente('2026-10-04', '2026-10-14')).toBe('Hace 10 días');
    expect(edadPendiente('2026-09-30', '2026-10-01')).toBe('Ayer');
    // A future date (clock skew) never shows a negative age
    expect(edadPendiente('2026-10-15', '2026-10-14')).toBe('Hoy');
  });

  it('names the reason and maps the priority to a state tone', () => {
    expect(textoMotivo('visita')).toBe('Visita programada');
    expect(textoMotivo('garantia')).toBe('Garantía');
    expect(textoMotivo(null)).toBe('');
    expect(MAPA_PRIORIDAD['1']).toEqual({ etiqueta: 'Alta', tono: 'error' });
    expect(MAPA_PRIORIDAD['2'].tono).toBe('aviso');
    expect(MAPA_PRIORIDAD['3'].tono).toBe('neutro');
  });
});

describe('pending rows in the general Soporte table', () => {
  it('labels a pending row with its reason, and nothing for a solved one', () => {
    expect(etiquetaPendiente({ estado: 'pendiente', motivo_pendiente: 'garantia' })).toBe('Pendiente · Garantía');
    expect(etiquetaPendiente({ estado: 'pendiente', motivo_pendiente: null })).toBe('Pendiente');
    expect(etiquetaPendiente({ estado: 'resuelta', motivo_pendiente: null })).toBe('');
  });

  it('offers "Resolver" only on pending rows', () => {
    expect(accionesTablaSoporte({ estado: 'resuelta' }).map((a) => a.clave)).toEqual(['ver']);
    expect(accionesTablaSoporte({ estado: 'pendiente' }).map((a) => a.clave)).toEqual(['ver', 'resolver']);
    expect(accionesTablaSoporte({ estado: 'pendiente' })).toBe(accionesTablaSoporte({ estado: 'pendiente' }));
  });

  it('never opens the general edit form for a pending ticket', () => {
    expect(editableEnSoporte({ estado: 'resuelta' }, true)).toBe(true);
    expect(editableEnSoporte({ estado: 'resuelta' }, false)).toBe(false);
    expect(editableEnSoporte({ estado: 'pendiente' }, true)).toBe(false);
  });

  it('reads the row to highlight from the ?id= query param', () => {
    expect(idResaltado('42')).toBe(42);
    expect(idResaltado(undefined)).toBeNull();
    expect(idResaltado('')).toBeNull();
    expect(idResaltado('abc')).toBeNull();
    expect(idResaltado('-3')).toBeNull();
  });
});

describe('tickets escalated from a lab in the Pendientes inbox', () => {
  it('offers "Devolver al lab" only to whoever can close a ticket that came from a lab', () => {
    const claves = (r: boolean, a: boolean, lab: boolean) => accionesPendiente(r, a, lab).map((x) => x.clave);
    expect(claves(true, true, true)).toEqual(['resolver', 'devolver', 'reasignar']);
    expect(claves(true, false, true)).toEqual(['resolver', 'devolver']);
    expect(claves(true, true, false)).toEqual(['resolver', 'reasignar']);
    expect(claves(false, true, true)).toEqual(['reasignar']);
    expect(claves(false, false, true)).toEqual([]);
    // constants: the same array on every change detection
    expect(accionesPendiente(true, true, true)).toBe(accionesPendiente(true, true, true));
  });

  it('requires a trimmed reason within the limit', () => {
    expect(motivoDevolucionValido('  falta repuesto  ')).toBe(true);
    expect(motivoDevolucionValido('   ')).toBe(false);
    expect(motivoDevolucionValido('x'.repeat(MOTIVO_DEVOLUCION_MAX))).toBe(true);
    expect(motivoDevolucionValido('x'.repeat(MOTIVO_DEVOLUCION_MAX + 1))).toBe(false);
  });

  it('labels the lab origin with a semantic tone', () => {
    expect(MAPA_ORIGEN['lab']).toEqual({ etiqueta: 'Desde laboratorio', tono: 'progreso', icono: 'laboratorio' });
  });
});
