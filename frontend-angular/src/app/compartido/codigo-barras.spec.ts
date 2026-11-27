import { codigoBarrasNumero, MARGEN_CODIGO, simbolosCode128 } from './codigo-barras';

describe('codigo-barras (Code 128)', () => {
  it('encodes an odd number of digits as the first digit in set B, then pairs in set C', () => {
    // Start B, "1", switch to C, "24", check (104 + 17·1 + 99·2 + 24·3) % 103 = 82
    expect(simbolosCode128(124)).toEqual([104, 17, 99, 24, 82]);
  });

  it('starts an even number of digits in set B and switches to C at once', () => {
    // Start B, switch to C, "10", "00", check (104 + 99·1 + 10·2 + 0·3) % 103 = 17
    expect(simbolosCode128(1000)).toEqual([104, 99, 10, 0, 17]);
  });

  it('draws 11 modules per symbol, 13 for the stop and a blank margin each side', () => {
    const codigo = codigoBarrasNumero(124);
    expect(codigo.modulos).toBe(5 * 11 + 13 + 2 * MARGEN_CODIGO);
    expect(codigo.barras[0].x).toBe(MARGEN_CODIGO);
    // Every symbol has three bars, the stop four
    expect(codigo.barras).toHaveLength(5 * 3 + 4);
  });

  it('encodes a single digit in set B without switching to C', () => {
    // Start B, "7", check (104 + 23·1) % 103 = 24
    expect(simbolosCode128(7)).toEqual([104, 23, 24]);
  });

  it('never encodes a negative or fractional number', () => {
    expect(simbolosCode128(-5)).toEqual(simbolosCode128(0));
    expect(simbolosCode128(7.9)).toEqual(simbolosCode128(7));
  });
});
