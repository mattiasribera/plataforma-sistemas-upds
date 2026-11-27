import { describe, expect, it } from 'vitest';
import { tokenRenovado } from './auth.interceptor';

describe('tokenRenovado', () => {
  it('takes the renewed token of the session that sent the request', () => {
    expect(tokenRenovado('nuevo', 'viejo', 'viejo')).toBe('nuevo');
  });

  it('ignores a response without a renewed token', () => {
    expect(tokenRenovado(null, 'viejo', 'viejo')).toBeNull();
    expect(tokenRenovado('', 'viejo', 'viejo')).toBeNull();
  });

  it('never replaces a session opened or closed after the request', () => {
    expect(tokenRenovado('nuevo', 'viejo', 'otra-sesion')).toBeNull();
    expect(tokenRenovado('nuevo', 'viejo', null)).toBeNull();
    expect(tokenRenovado('nuevo', null, null)).toBeNull();
  });
});
