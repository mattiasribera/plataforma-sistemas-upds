import { VIDA_MARCA_MS, coincideId, debeResaltar, nuevaMarca } from './resaltado';

describe('row highlight after a save', () => {
  it('matches a row by id, by any of its ids, or by its items', () => {
    expect(coincideId(5, 5)).toBe(true);
    expect(coincideId('5', 5)).toBe(true);
    expect(coincideId(6, 5)).toBe(false);
    expect(coincideId([{ id: 3 }, { id: 5 }], 5)).toBe(true);
    expect(coincideId([1, 2], 5)).toBe(false);
    expect(coincideId(null, 5)).toBe(false);
  });

  it('highlights only the marked row of the marked list, while the mark is fresh', () => {
    const marca = nuevaMarca('vencimientos', 7, 1000);
    expect(debeResaltar(marca, 'vencimientos', 7, 1100)).toBe(true);
    expect(debeResaltar(marca, 'usuarios', 7, 1100)).toBe(false);
    expect(debeResaltar(marca, 'vencimientos', 8, 1100)).toBe(false);
    expect(debeResaltar(marca, 'vencimientos', 7, 1000 + VIDA_MARCA_MS + 1)).toBe(false);
    expect(debeResaltar(null, 'vencimientos', 7, 1100)).toBe(false);
  });
});
