/**
 * Code 128 barcodes for numbers (the Soporte ticket stub): a real code that any scanner or
 * phone camera reads back as the number. Bar and space widths of symbols 0–105, then the stop.
 */
const PATRONES = (
  '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 ' +
  '123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 ' +
  '232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 ' +
  '313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 ' +
  '111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 ' +
  '111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 ' +
  '114311 411113 411311 113141 114131 311141 411131 211412 211214 211232'
).split(' ');
const PARADA = '2331112';
const INICIO_B = 104;
const CAMBIO_A_C = 99;

/** Blank space each side, in bar widths: readers want half the start symbol (11) clear before it */
export const MARGEN_CODIGO = 11;

export interface CodigoBarras {
  /** Total width in modules (thinnest bar), margins included */
  modulos: number;
  /** Dark bars, in modules from the left edge */
  barras: { x: number; ancho: number }[];
}

/**
 * Symbol values of a number, check symbol included. Always starts in set B: a code that starts
 * in set C is not read next to the dark stub (tested with ZXing). An odd count keeps its first
 * digit in B; the rest go two per symbol in set C.
 */
export function simbolosCode128(numero: number): number[] {
  const digitos = String(Math.max(0, Math.trunc(numero)));
  const impar = digitos.length % 2 === 1;
  const simbolos = impar ? [INICIO_B, digitos.charCodeAt(0) - 32] : [INICIO_B];
  if (digitos.length > 1) simbolos.push(CAMBIO_A_C);
  for (let i = impar ? 1 : 0; i < digitos.length; i += 2) simbolos.push(Number(digitos.slice(i, i + 2)));
  const suma = simbolos.reduce((total, valor, i) => total + valor * Math.max(1, i), 0);
  return [...simbolos, suma % 103];
}

export function codigoBarrasNumero(numero: number): CodigoBarras {
  const barras: { x: number; ancho: number }[] = [];
  let x = MARGEN_CODIGO;
  for (const patron of [...simbolosCode128(numero).map((s) => PATRONES[s]), PARADA]) {
    [...patron].forEach((ancho, i) => {
      if (i % 2 === 0) barras.push({ x, ancho: Number(ancho) });
      x += Number(ancho);
    });
  }
  return { modulos: x + MARGEN_CODIGO, barras };
}
