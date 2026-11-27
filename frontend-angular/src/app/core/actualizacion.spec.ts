import { ESPERA_REVISION_MS, debeBuscarVersion, esVersionLista } from './actualizacion';

describe('app update prompt', () => {
  it('reacts only to a version that is downloaded and ready', () => {
    expect(esVersionLista({ type: 'VERSION_READY' })).toBe(true);
    expect(esVersionLista({ type: 'VERSION_DETECTED' })).toBe(false);
    expect(esVersionLista({ type: 'NO_NEW_VERSION_DETECTED' })).toBe(false);
    expect(esVersionLista({ type: 'VERSION_INSTALLATION_FAILED' })).toBe(false);
  });

  it('checks again when the tab comes back, at most once per wait period', () => {
    const t0 = 1_000_000;
    expect(debeBuscarVersion(null, t0, true)).toBe(true);
    expect(debeBuscarVersion(t0, t0 + ESPERA_REVISION_MS - 1, true)).toBe(false);
    expect(debeBuscarVersion(t0, t0 + ESPERA_REVISION_MS, true)).toBe(true);
    expect(debeBuscarVersion(t0, t0 + ESPERA_REVISION_MS * 3, false)).toBe(false);
  });
});
