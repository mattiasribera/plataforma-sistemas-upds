import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fechaLarga, hoyIso } from './fechas';

// 00:30 of 2026-10-14 in La Paz (UTC-4)
const MEDIA_NOCHE_Y_MEDIA = new Date('2026-10-14T04:30:00Z');

describe('hoyIso', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(MEDIA_NOCHE_Y_MEDIA);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  for (const zona of ['America/La_Paz', 'America/Lima', 'UTC']) {
    it(`is the La Paz day after midnight whatever the device zone (${zona})`, () => {
      vi.stubEnv('TZ', zona);
      expect(hoyIso()).toBe('2026-10-14');
    });
  }

  it('is still the same La Paz day just before midnight', () => {
    vi.setSystemTime(new Date('2026-10-14T03:59:00Z'));
    vi.stubEnv('TZ', 'UTC');
    expect(hoyIso()).toBe('2026-10-13');
  });
});

describe('fechaLarga', () => {
  it('formats an ISO date as weekday dd/mm/yyyy', () => {
    expect(fechaLarga('2026-10-13')).toBe('martes 13/10/2026');
  });

  for (const valor of ['', 'null', 'undefined', '13/10/2026', '2026-10-13T10:00:00Z']) {
    it(`is empty for a non-ISO input (${JSON.stringify(valor)})`, () => {
      expect(fechaLarga(valor)).toBe('');
    });
  }

  it('is empty for a missing value', () => {
    expect(fechaLarga(undefined as unknown as string)).toBe('');
  });
});
