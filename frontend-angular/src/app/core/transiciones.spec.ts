import { debeAnimarNavegacion, rutaSinConsulta, type NodoRuta } from './transiciones';

/** Builds a root → leaf chain of route snapshots from path segments per level */
function ruta(...niveles: string[][]): NodoRuta {
  const raiz: NodoRuta = { url: [], firstChild: null };
  let actual = raiz;
  for (const segmentos of niveles) {
    const hijo: NodoRuta = { url: segmentos.map((path) => ({ path })), firstChild: null };
    actual.firstChild = hijo;
    actual = hijo;
  }
  return raiz;
}

describe('route transitions', () => {
  it('keys a route by its path segments from root to leaf', () => {
    expect(rutaSinConsulta(ruta([], ['soporte', 'atenciones'], ['12']))).toBe('/soporte/atenciones/12');
    expect(rutaSinConsulta(ruta())).toBe('/');
  });

  it('animates moving to another page', () => {
    expect(debeAnimarNavegacion(ruta([], ['centro']), ruta([], ['vencimientos']), false)).toBe(true);
    expect(debeAnimarNavegacion(ruta([], ['atenciones'], ['1']), ruta([], ['atenciones'], ['2']), false)).toBe(true);
  });

  it('stays still when only the query string changes (filters, ?lab=)', () => {
    expect(debeAnimarNavegacion(ruta([], ['laboratorios']), ruta([], ['laboratorios']), false)).toBe(false);
  });

  it('never animates when the user asks for reduced motion', () => {
    expect(debeAnimarNavegacion(ruta([], ['centro']), ruta([], ['usuarios']), true)).toBe(false);
  });
});
