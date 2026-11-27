import { formatoDinero } from './dinero';

describe('formatoDinero', () => {
  it('uses a dot for thousands and a comma for decimals', () => {
    expect(formatoDinero('12000.00', 'USD')).toBe('12.000,00 USD');
    expect(formatoDinero('350.00', 'BOB')).toBe('350,00 BOB');
    expect(formatoDinero('1234567.5', 'BOB')).toBe('1.234.567,50 BOB');
    expect(formatoDinero('0', 'BOB')).toBe('0,00 BOB');
  });

  it('keeps the exact decimal text (no float rounding)', () => {
    expect(formatoDinero('9999999999.99', 'USD')).toBe('9.999.999.999,99 USD');
    expect(formatoDinero(1500, 'BOB')).toBe('1.500,00 BOB');
  });

  it('shows a dash for a missing or invalid amount', () => {
    expect(formatoDinero(null, 'BOB')).toBe('—');
    expect(formatoDinero('', 'BOB')).toBe('—');
    expect(formatoDinero('abc', 'BOB')).toBe('—');
  });

  it('omits the currency when none is given', () => {
    expect(formatoDinero('1000', '')).toBe('1.000,00');
  });
});
