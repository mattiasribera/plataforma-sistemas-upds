import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hoyDesempeno, ultimosDias } from './periodo-desempeno';

// 00:30 of 2026-10-14 in La Paz (UTC-4)
const MEDIA_NOCHE_Y_MEDIA = new Date('2026-10-14T04:30:00Z');

describe('Desempeño "today" after midnight', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(MEDIA_NOCHE_Y_MEDIA);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  for (const zona of ['America/La_Paz', 'America/Lima', 'UTC']) {
    it(`is the La Paz day whatever the device zone (${zona})`, () => {
      vi.stubEnv('TZ', zona);
      expect(hoyDesempeno()).toBe('2026-10-14');
    });
  }

  it('the last 7 days end today in La Paz', () => {
    vi.stubEnv('TZ', 'America/Lima');
    expect(ultimosDias(7)).toEqual({ desde: '2026-10-08', hasta: '2026-10-14' });
  });

  it('counts both ends from an explicit day', () => {
    expect(ultimosDias(1, '2026-10-14')).toEqual({ desde: '2026-10-14', hasta: '2026-10-14' });
    expect(ultimosDias(30, '2026-10-14')).toEqual({ desde: '2026-09-15', hasta: '2026-10-14' });
  });
});
