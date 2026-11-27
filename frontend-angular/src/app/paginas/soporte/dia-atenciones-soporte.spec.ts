import { AtencionSoporte } from '../../core/soporte.service';
import { coincideTexto } from './dia-atenciones-soporte.component';

describe('coincideTexto (search of the dashboard day modal)', () => {
  const a = {
    descripcion: 'La impresora no imprime', solucion: 'Se cambió el tóner', area_solicitante: 'Finanzas', area_nombre: 'Finanzas',
  } as AtencionSoporte;

  it('finds text in the description, solution or área, ignoring accents and case', () => {
    expect(coincideTexto(a, 'IMPRESORA')).toBe(true);
    expect(coincideTexto(a, 'toner')).toBe(true);
    expect(coincideTexto(a, 'finan')).toBe(true);
    expect(coincideTexto(a, 'redes')).toBe(false);
  });

  it('an empty search matches everything', () => {
    expect(coincideTexto(a, '  ')).toBe(true);
  });
});
