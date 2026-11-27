import {
  chipSuplencia, errorSolicitud, ESTADO_SUPLENCIA, etiquetaTurnoHoy, puedeCancelar, Suplencia, textoSuplencia,
} from './suplencias';

const suplencia = (cambios: Partial<Suplencia> = {}): Suplencia => ({
  id: 1, fecha: '2026-10-20', turno: 'T', estado: 'pendiente', motivo: 'Cita médica', nota_resolucion: null,
  ambiente_id: null, resuelta_en: null, creado_en: '2026-10-14T12:00:00Z', resuelta_por: null,
  titular: { id: 'a', nombre_completo: 'Ana Pérez' }, suplente: { id: 'b', nombre_completo: 'Bruno Díaz' },
  ambiente: null, solicitada_por: 'Ana Pérez', resuelta_por_nombre: null, hora_inicio: '14:30', hora_fin: '18:30',
  ...cambios,
});

describe('suplencias', () => {
  it('labels states in Spanish', () => {
    expect(ESTADO_SUPLENCIA).toEqual({ pendiente: 'Pendiente', aprobada: 'Aprobada', rechazada: 'Rechazada', cancelada: 'Cancelada' });
  });

  it('marks a covered turno with the titular name', () => {
    expect(chipSuplencia({ origen: 'suplencia', titular: 'Ana Pérez' })).toBe('Suplencia de Ana Pérez');
    expect(chipSuplencia({ origen: 'propio', titular: null })).toBe('');
  });

  it('names a turno of the day with its hours', () => {
    expect(etiquetaTurnoHoy({ turno: 'T', hora_inicio: '14:30', hora_fin: '18:30' })).toBe('Tarde · 14:30–18:30');
    expect(etiquetaTurnoHoy({ turno: 'MD', hora_inicio: null, hora_fin: null })).toBe('Mediodía');
  });

  it('describes a cover in one line', () => {
    expect(textoSuplencia(suplencia())).toBe('Tarde 20/10 · 14:30–18:30 · Bruno Díaz cubre a Ana Pérez');
  });

  it('validates the request form', () => {
    const base = { fecha: '2026-10-20', turno: 'T' as const, suplente_id: 'b', motivo: 'Cita médica' };
    expect(errorSolicitud(base, '2026-10-14')).toBeNull();
    expect(errorSolicitud({ ...base, fecha: '2026-10-13' }, '2026-10-14')).toBe('Esa fecha ya pasó.');
    expect(errorSolicitud({ ...base, turno: null }, '2026-10-14')).toBe('Elige el turno que necesitas cubrir.');
    expect(errorSolicitud({ ...base, suplente_id: null }, '2026-10-14')).toBe('Elige quién te cubre.');
    expect(errorSolicitud({ ...base, motivo: ' a ' }, '2026-10-14')).toBe('Escribe el motivo (al menos 3 letras).');
  });

  it('lets the titular cancel only a pending request; equipo also an approved one', () => {
    expect(puedeCancelar(suplencia(), 'a', false)).toBe(true);
    expect(puedeCancelar(suplencia(), 'b', false)).toBe(false);
    expect(puedeCancelar(suplencia({ estado: 'aprobada' }), 'a', false)).toBe(false);
    expect(puedeCancelar(suplencia({ estado: 'aprobada' }), 'z', true)).toBe(true);
    expect(puedeCancelar(suplencia({ estado: 'rechazada' }), 'z', true)).toBe(false);
  });
});
