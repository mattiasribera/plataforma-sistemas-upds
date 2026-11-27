/**
 * API responses the service worker keeps (ngsw-config.json `dataGroups`, e.g. the catalogs) live in
 * Cache Storage under `ngsw:<scope>:<version>:data:<group>:cache`. They are emptied on sign-out so
 * the next person on a shared lab PC never gets the previous session's data from the cache.
 *
 * Entries are deleted one by one instead of deleting the cache: the service worker keeps that
 * cache open, and a deleted cache would stay alive inside it until the worker restarts.
 * The app shell (`:assets:` caches) is kept, so the app still opens fast and offline.
 */
export async function borrarDatosEnCache(api: CacheStorage | undefined = globalThis.caches): Promise<void> {
  if (!api) return;
  try {
    for (const nombre of await api.keys()) {
      if (!/:data:[^:]+:cache$/.test(nombre)) continue;
      const cache = await api.open(nombre);
      for (const req of await cache.keys()) await cache.delete(req);
    }
  } catch {
    // Storage unavailable or blocked: signing out must not fail because of it
  }
}
