import { describe, expect, it } from 'vitest';
import { destinoDeParametros, destinoSeguro, LARGO_MAXIMO_DESTINO, PARAM_DESTINO } from './volver';

describe('returnUrl validator (only internal relative paths)', () => {
  it('accepts internal deep links with their query', () => {
    expect(destinoSeguro('/laboratorios/LAB-1/pc/12')).toBe('/laboratorios/LAB-1/pc/12');
    expect(destinoSeguro('/inventario/activos/7?tab=historial')).toBe('/inventario/activos/7?tab=historial');
    expect(destinoSeguro('/soporte/pendientes#fila-3')).toBe('/soporte/pendientes#fila-3');
  });

  it.each([
    null, undefined, '', 'laboratorios', '//evil.com', '/\\evil.com', '\\\\evil.com', 'https://x', 'http://evil.com/a',
    'javascript:alert(1)', '/ok\\..\\evil', '%2F%2Fevil.com', '/%2Fevil.com', '%2F%5Cevil.com', '/%5Cevil.com',
    '/%E0%A4%A', '/a\nb', '/a\tb', '/', '/login', '/login?returnUrl=/x',
  ])('rejects %j', (valor) => {
    expect(destinoSeguro(valor)).toBeNull();
  });

  it('caps the length', () => {
    expect(destinoSeguro('/' + 'a'.repeat(LARGO_MAXIMO_DESTINO - 1))).not.toBeNull();
    expect(destinoSeguro('/' + 'a'.repeat(LARGO_MAXIMO_DESTINO))).toBeNull();
  });

  it('decodes an encoded internal path before using it', () => {
    expect(destinoSeguro('%2Finventario%2Factivos%2F7')).toBe('/inventario/activos/7');
  });

  it('reads returnUrl first and the legacy volver parameter second', () => {
    expect(PARAM_DESTINO).toBe('returnUrl');
    const params = (m: Record<string, string>) => ({ get: (k: string) => m[k] ?? null });
    expect(destinoDeParametros(params({ returnUrl: '/a', volver: '/b' }))).toBe('/a');
    expect(destinoDeParametros(params({ volver: '/b' }))).toBe('/b');
    expect(destinoDeParametros(params({ returnUrl: '//evil.com' }))).toBeNull();
    expect(destinoDeParametros(params({}))).toBeNull();
  });
});
