import { describe, expect, it } from 'vitest';
import { agruparParecidas, filtrarParecidas, textoUso } from './parecidas-soporte';

type Fila = Parameters<typeof agruparParecidas>[0][number];

const fila = (descripcion: string, solucion: string | null, fecha_registro: string, estado: Fila['estado'] = 'resuelta'): Fila =>
  ({ descripcion, solucion, fecha_registro, estado });

describe('agruparParecidas', () => {
  it('groups identical text ignoring case, accents and spaces', () => {
    const lista = agruparParecidas([
      fila('No podía imprimir', 'Se reinstaló el driver', '2026-10-01'),
      fila('no podia  imprimir', 'se reinstalo el driver ', '2026-10-10'),
      fila('Atasco de papel', 'Se retiró el papel', '2026-10-05'),
    ]);
    expect(lista).toHaveLength(2);
    expect(lista[0]).toMatchObject({ veces: 2, ultima: '2026-10-10', descripcion: 'no podia  imprimir' });
  });

  it('skips pending rows and rows without a solution', () => {
    const lista = agruparParecidas([
      fila('Sin red', null, '2026-10-01', 'pendiente'),
      fila('Sin red', '   ', '2026-10-02'),
      fila('', 'Algo', '2026-10-02'),
    ]);
    expect(lista).toEqual([]);
  });

  it('sorts by uses, then by the newest date', () => {
    const lista = agruparParecidas([
      fila('A', 'a', '2026-09-01'),
      fila('B', 'b', '2026-10-01'),
      fila('C', 'c', '2026-08-01'),
      fila('C', 'c', '2026-08-02'),
    ]);
    expect(lista.map((p) => p.descripcion)).toEqual(['C', 'B', 'A']);
  });
});

describe('filtrarParecidas', () => {
  const lista = agruparParecidas([
    fila('Problemas para ingresar al SAADS', 'Se restableció la contraseña', '2026-10-01'),
    fila('Usuario bloqueado', 'Se desbloqueó en el dominio', '2026-10-02'),
  ]);

  it('matches the description or the solution, without accents', () => {
    expect(filtrarParecidas(lista, 'saads')).toHaveLength(1);
    expect(filtrarParecidas(lista, 'desbloqueo')).toHaveLength(1);
  });

  it('returns everything for an empty search', () => {
    expect(filtrarParecidas(lista, '  ')).toBe(lista);
  });
});

describe('textoUso', () => {
  it('says how often and how recently', () => {
    expect(textoUso({ veces: 1, ultima: '2026-10-22' }, '2026-10-22')).toBe('Usada 1 vez · última hoy');
    expect(textoUso({ veces: 3, ultima: '2026-10-21' }, '2026-10-22')).toBe('Usada 3 veces · última ayer');
    expect(textoUso({ veces: 2, ultima: '2026-10-18' }, '2026-10-22')).toBe('Usada 2 veces · última hace 4 días');
    expect(textoUso({ veces: 2, ultima: '2026-09-30' }, '2026-10-22')).toMatch(/^Usada 2 veces · última el 30\/09/);
  });
});
