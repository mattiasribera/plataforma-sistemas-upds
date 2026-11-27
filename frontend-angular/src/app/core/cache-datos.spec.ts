import { describe, expect, it } from 'vitest';
import { borrarDatosEnCache } from './cache-datos';

/** In-memory CacheStorage with the names the Angular service worker uses */
function almacen(contenido: Record<string, string[]>) {
  const cajas = new Map(Object.entries(contenido).map(([n, urls]) => [n, new Set(urls)]));
  const api = {
    keys: async () => [...cajas.keys()],
    open: async (nombre: string) => {
      const caja = cajas.get(nombre) ?? new Set<string>();
      cajas.set(nombre, caja);
      return {
        keys: async () => [...caja].map((url) => ({ url }) as Request),
        delete: async (req: Request) => caja.delete(req.url),
      } as unknown as Cache;
    },
  } as unknown as CacheStorage;
  return { api, cajas };
}

describe('borrarDatosEnCache', () => {
  it('empties the cached API data groups (catalogs) so the next user on the device never sees them', async () => {
    const { api, cajas } = almacen({
      'ngsw:/:1:data:catalogos:cache': ['https://app/api/asignacion/docentes', 'https://app/api/asignacion/carreras'],
      'ngsw:/:db:1:data:catalogos:age': ['https://app/age'],
    });
    await borrarDatosEnCache(api);
    expect(cajas.get('ngsw:/:1:data:catalogos:cache')?.size).toBe(0);
  });

  it('keeps the app shell (JS, CSS, index) cached, so the app still opens fast and offline', async () => {
    const { api, cajas } = almacen({
      'ngsw:/:abc123:assets:app:cache': ['https://app/main-XYZ.js', 'https://app/index.html'],
      'ngsw:/:1:data:catalogos:cache': ['https://app/api/asignacion/docentes'],
    });
    await borrarDatosEnCache(api);
    expect(cajas.get('ngsw:/:abc123:assets:app:cache')?.size).toBe(2);
  });

  it('does nothing when the browser has no Cache Storage (old browser, insecure origin)', async () => {
    await expect(borrarDatosEnCache(undefined)).resolves.toBeUndefined();
  });

  it('never throws, so a storage error cannot block signing out', async () => {
    const roto = { keys: async () => { throw new Error('SecurityError'); } } as unknown as CacheStorage;
    await expect(borrarDatosEnCache(roto)).resolves.toBeUndefined();
  });
});
