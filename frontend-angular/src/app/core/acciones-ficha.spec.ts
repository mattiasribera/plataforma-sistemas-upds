import { describe, expect, it } from 'vitest';
import { accionesFichaActivo, accionesFichaPc, consultaNuevaAtencion } from './acciones-ficha';

describe('quick actions of the fichas opened from a QR', () => {
  it('lab PC: "Reportar falla" only for operators with atenciones_labs editar', () => {
    expect(accionesFichaPc(true, true)).toEqual(['reportar', 'historial']);
    // Encargado/Técnico without lab write level, or a read-only role
    expect(accionesFichaPc(true, false)).toEqual(['historial']);
    expect(accionesFichaPc(false, true)).toEqual(['historial']);
  });

  it('office asset: "Registrar atención de Soporte" only with soporte_atenciones editar', () => {
    expect(accionesFichaActivo(true)).toEqual(['soporte', 'linea']);
    expect(accionesFichaActivo(false)).toEqual(['linea']);
  });

  it('builds the Nueva atención query with the asset and its área', () => {
    expect(consultaNuevaAtencion({ id: 7, area_id: 3 })).toEqual({ activo_id: 7, area_id: 3 });
  });
});
