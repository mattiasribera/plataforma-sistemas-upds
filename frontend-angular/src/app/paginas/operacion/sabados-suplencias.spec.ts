import { describe, expect, it } from 'vitest';
import type { SabadosMes } from '../../core/modelos';
import { suplenciasPorCelda } from './sabados-suplencias';

const persona = (id: string, nombre_completo: string) => ({ id, nombre_completo });

function mes(): SabadosMes {
  const turno = (t: 'M' | 'MD' | 'T', suplencias: SabadosMes['sabados'][number]['turnos'][number]['suplencias']) => ({
    turno: t, hora_inicio: '08:00:00', hora_fin: '12:00:00', personalizado: false, auxiliares: [], suplencias,
  });
  return {
    anio: 2035, mes: 4, horarios: [],
    sabados: [
      {
        fecha: '2035-04-07', planificado: true, nota: null,
        turnos: [
          turno('M', []),
          turno('T', [
            { titular: persona('a', 'Ana Pérez'), suplente: persona('b', 'Beto Rojas') },
            { titular: persona('c', 'Carla Díaz'), suplente: persona('b', 'Beto Rojas') },
          ]),
        ],
      },
      { fecha: '2035-04-14', planificado: false, nota: null, turnos: [turno('M', [])] },
    ],
  };
}

describe('suplenciasPorCelda', () => {
  it('labels the titular cell of the date with "<suplente> cubre a <titular>"', () => {
    expect(suplenciasPorCelda(mes())).toEqual({
      '2035-04-07|a': ['Beto Rojas cubre a Ana Pérez'],
      '2035-04-07|c': ['Beto Rojas cubre a Carla Díaz'],
    });
  });

  it('is empty without a plan or without suplencias', () => {
    expect(suplenciasPorCelda(null)).toEqual({});
    const sinSuplencias = mes();
    sinSuplencias.sabados = sinSuplencias.sabados.slice(1);
    expect(suplenciasPorCelda(sinSuplencias)).toEqual({});
  });
});
