import {
  VIDA_CACHE_FICHA_MS,
  abrePorToque,
  cacheVigente,
  claveFicha,
  idFichaValido,
  puedeVerFicha,
  textoEquipos,
} from './ficha';

describe('hover cards', () => {
  it('keys the cache by kind and id', () => {
    expect(claveFicha('pc', 12)).toBe('pc:12');
    expect(claveFicha('auxiliar', 'a-b')).toBe('auxiliar:a-b');
  });

  it('reuses a loaded card for 60 s only', () => {
    expect(cacheVigente(1000, 1000 + VIDA_CACHE_FICHA_MS - 1)).toBe(true);
    expect(cacheVigente(1000, 1000 + VIDA_CACHE_FICHA_MS)).toBe(false);
    expect(cacheVigente(undefined, 1000)).toBe(false);
  });

  it('asks for data only when the viewer holds every module of that kind', () => {
    const solo = (...m: string[]) => (x: string) => m.includes(x);
    expect(puedeVerFicha('tecnico', solo('soporte_atenciones'))).toBe(true);
    expect(puedeVerFicha('auxiliar', solo('atenciones_labs'))).toBe(false);
    expect(puedeVerFicha('auxiliar', solo('equipo'))).toBe(true);
    expect(puedeVerFicha('laboratorio', solo('laboratorios'))).toBe(false);
    expect(puedeVerFicha('laboratorio', solo('laboratorios', 'tablero'))).toBe(true);
    expect(puedeVerFicha('pc', solo('laboratorios'))).toBe(true);
  });

  it('needs a real id to load anything', () => {
    expect(idFichaValido(5)).toBe(true);
    expect(idFichaValido('2b1c')).toBe(true);
    expect(idFichaValido(null)).toBe(false);
    expect(idFichaValido(undefined)).toBe(false);
    expect(idFichaValido('')).toBe(false);
    expect(idFichaValido(Number.NaN)).toBe(false);
  });

  it('opens on tap for touch and pen, on hover for the mouse', () => {
    expect(abrePorToque('touch')).toBe(true);
    expect(abrePorToque('pen')).toBe(true);
    expect(abrePorToque('mouse')).toBe(false);
    expect(abrePorToque('')).toBe(false);
  });

  it('writes PC counts with the noun', () => {
    expect(textoEquipos(12, 14)).toBe('12 de 14 PCs operativas');
    expect(textoEquipos(1, 1)).toBe('1 de 1 PC operativa');
    expect(textoEquipos(0, 0)).toBe('Sin PCs registradas');
  });
});
