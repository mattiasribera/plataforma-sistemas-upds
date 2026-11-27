import type { Route } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { routes } from '../../app.routes';
import { necesitaCatalogos, type NodoRuta } from './rutas-sin-catalogos';

/** Snapshot chain root -> ... -> leaf, each level with its route data */
function cadena(...datos: Record<string, unknown>[]): NodoRuta {
  return datos.reduceRight<NodoRuta | null>((hijo, data) => ({ data, firstChild: hijo }), null)!;
}

function hijoDelLayout(path: string): Route | undefined {
  return routes.find((r) => r.path === '' && r.children)?.children?.find((r) => r.path === path);
}

describe('necesitaCatalogos', () => {
  it('waits for the catalogs by default', () => {
    expect(necesitaCatalogos(cadena({}, {}))).toBe(true);
  });

  it('does not wait when the active leaf route is marked sinCatalogos', () => {
    expect(necesitaCatalogos(cadena({}, { sinCatalogos: true }))).toBe(false);
  });

  it('only the active branch counts: a marked parent does not free a child that is not marked', () => {
    expect(necesitaCatalogos(cadena({}, { sinCatalogos: true }, {}))).toBe(true);
  });

  it('waits when there is no route yet', () => {
    expect(necesitaCatalogos(null)).toBe(true);
  });
});

describe('home routes render without the catalogs', () => {
  it.each(['centro', 'soporte/inicio', 'mi-turno'])('%s is marked sinCatalogos', (path) => {
    expect(hijoDelLayout(path)?.data?.['sinCatalogos']).toBe(true);
  });

  it.each(['', 'dia', 'atenciones', 'laboratorios'])("'%s' still waits for the catalogs", (path) => {
    const ruta = hijoDelLayout(path);
    expect(ruta).toBeDefined();
    expect(ruta?.data?.['sinCatalogos']).toBeUndefined();
  });
});
