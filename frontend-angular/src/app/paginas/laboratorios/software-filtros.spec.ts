import { Software } from '../../core/modelos';
import { agruparPorCategoria, filtrarSoftware, LICENCIAS, SIN_CATEGORIA, textoLicencia, TIPOS_SOFTWARE } from './software-filtros';

const sw = (id: number, nombre: string, extra: Partial<Software> = {}): Software => ({
  id, nombre, licencia: 'gratuita', uso: '', esencial: false, docentes: false, activo: true, ambientes: [],
  tipo: 'programa', categoria: null, version: null, notas: null, ...extra,
});

describe('filtros del catálogo de software', () => {
  it('has a Spanish label for every licencia and tipo', () => {
    expect(LICENCIAS.map((l) => l.valor)).toEqual(
      ['gratuita', 'educativa', 'mixta', 'suscripcion', 'paga', 'comercial', 'sin_licencia', 'por_verificar']);
    expect(textoLicencia('sin_licencia')).toBe('Sin licencia');
    expect(textoLicencia('suscripcion')).toBe('Suscripción');
    expect(TIPOS_SOFTWARE.map((t) => t.texto)).toEqual(['Programa', 'ISO / sistema operativo']);
  });

  it('filters by tipo, licencia and accent-insensitive text over name, categoria and uso', () => {
    const lista = [
      sw(1, 'Cisco Packet Tracer', { categoria: 'Redes' }),
      sw(2, 'Kali Linux', { tipo: 'iso', categoria: 'Seguridad' }),
      sw(3, 'SPSS', { licencia: 'sin_licencia', uso: 'Estadística' }),
    ];
    expect(filtrarSoftware(lista, { texto: '', tipo: null, licencia: null }).map((s) => s.id)).toEqual([1, 2, 3]);
    expect(filtrarSoftware(lista, { texto: '', tipo: 'iso', licencia: null }).map((s) => s.id)).toEqual([2]);
    expect(filtrarSoftware(lista, { texto: '', tipo: null, licencia: 'sin_licencia' }).map((s) => s.id)).toEqual([3]);
    expect(filtrarSoftware(lista, { texto: 'estadistica', tipo: null, licencia: null }).map((s) => s.id)).toEqual([3]);
    expect(filtrarSoftware(lista, { texto: 'redes', tipo: 'programa', licencia: null }).map((s) => s.id)).toEqual([1]);
  });

  it('groups by categoria: alphabetical, "Sin categoría" last, names sorted inside', () => {
    const grupos = agruparPorCategoria([
      sw(1, 'Wireshark', { categoria: 'Redes' }),
      sw(2, '7-Zip'),
      sw(3, 'Arduino IDE', { categoria: 'Electrónica' }),
      sw(4, 'Cisco Packet Tracer', { categoria: 'Redes' }),
      sw(5, 'Notas', { categoria: '  ' }),
    ]);
    expect(grupos.map((g) => g.categoria)).toEqual(['Electrónica', 'Redes', SIN_CATEGORIA]);
    expect(grupos[1].programas.map((s) => s.id)).toEqual([4, 1]);
    expect(grupos[2].programas.map((s) => s.id)).toEqual([2, 5]);
    expect(agruparPorCategoria([])).toEqual([]);
  });
});
