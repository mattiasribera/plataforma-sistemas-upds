/**
 * Money as read in Bolivia: thousands with a dot, two decimals after a comma
 * (`12.000,00 USD`). The API sends decimals as text (`"12000.00"`); the text is
 * formatted digit by digit so no float rounding can change an amount.
 */
export function formatoDinero(monto: string | number | null | undefined, moneda = ''): string {
  const texto = monto === null || monto === undefined ? '' : String(monto).trim();
  const partes = /^(-?)(\d+)(?:\.(\d+))?$/.exec(texto);
  if (!partes) return '—';
  const [, signo, enteros, decimales = ''] = partes;
  const miles = enteros.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const cifra = `${signo}${miles},${decimales.padEnd(2, '0').slice(0, 2)}`;
  return moneda ? `${cifra} ${moneda}` : cifra;
}
