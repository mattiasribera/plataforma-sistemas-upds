import { describe, expect, it } from 'vitest';
import { nombreDestino, opcionesArea } from './combo-area-soporte.component';
import type { DestinoSoporte } from './selector-area-soporte.component';

const destino = (clave: string, ruta: string): DestinoSoporte =>
  ({ clave, ruta, busca: ruta.toLowerCase(), grupo_padre_id: 1, grupo_id: null, area_id: null });

describe('opcionesArea', () => {
  it('lists places by their own name, alphabetically and ignoring accents', () => {
    const lista = opcionesArea([
      destino('a1', 'Administración › Finanzas › Cajas'),
      destino('a2', 'Académicos › Biblioteca'),
      destino('a3', 'Comercial › Admisiones'),
      destino('a4', 'Académicos › Área de idiomas'),
    ]);
    expect(lista.map((o) => o.nombre)).toEqual(['Admisiones', 'Área de idiomas', 'Biblioteca', 'Cajas']);
    expect(lista.every((o) => o.contexto === '')).toBe(true);
  });

  it('adds the path only to names used by more than one place', () => {
    const lista = opcionesArea([
      destino('g1', 'Administración › Rectorado'),
      destino('a1', 'Administración › Rectorado › Rectorado'),
      destino('a2', 'Comercial › Admisiones'),
    ]);
    expect(lista.map((o) => [o.nombre, o.contexto])).toEqual([
      ['Admisiones', ''],
      ['Rectorado', 'Administración'],
      ['Rectorado', 'Administración › Rectorado'],
    ]);
  });
});

describe('nombreDestino', () => {
  it('keeps the last step of the path', () => {
    expect(nombreDestino({ ruta: 'Administración › Finanzas › Cajas' })).toBe('Cajas');
    expect(nombreDestino({ ruta: 'Rectorado' })).toBe('Rectorado');
  });
});
