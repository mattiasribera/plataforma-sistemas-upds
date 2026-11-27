import { describe, expect, it } from 'vitest';
import {
  edadActual, MAPA_SEMAFORO, ordenarPorSemaforo, semaforo, soloVencidas, textoEdad, UMBRALES_HORAS,
} from './semaforo-pendientes';

const H = 60;

describe('aging traffic light thresholds (mirror of app/services/semaforo_pendientes.py)', () => {
  it('uses the same hours per priority as the API', () => {
    expect(UMBRALES_HORAS).toEqual({ 1: [2, 4], 2: [24, 48], 3: [72, 120] });
  });

  it.each([
    [1, 0, 'verde'], [1, 2 * H - 1, 'verde'], [1, 2 * H, 'amarillo'], [1, 4 * H, 'amarillo'], [1, 4 * H + 1, 'rojo'],
    [2, 24 * H - 1, 'verde'], [2, 24 * H, 'amarillo'], [2, 48 * H, 'amarillo'], [2, 48 * H + 1, 'rojo'],
    [3, 72 * H - 1, 'verde'], [3, 72 * H, 'amarillo'], [3, 120 * H, 'amarillo'], [3, 120 * H + 1, 'rojo'],
    [null, 48 * H + 1, 'rojo'], [7, 24 * H - 1, 'verde'],
  ] as const)('prioridad %s at %i min is %s', (prioridad, minutos, esperado) => {
    expect(semaforo(prioridad, minutos)).toBe(esperado);
  });

  it('maps each color to a status tone', () => {
    expect(MAPA_SEMAFORO['verde'].tono).toBe('exito');
    expect(MAPA_SEMAFORO['amarillo'].tono).toBe('aviso');
    expect(MAPA_SEMAFORO['rojo'].tono).toBe('error');
  });
});

describe('relative age label', () => {
  it('reads minutes, hours and days', () => {
    expect(textoEdad(0)).toBe('hace menos de 1 min');
    expect(textoEdad(15)).toBe('hace 15 min');
    expect(textoEdad(59)).toBe('hace 59 min');
    expect(textoEdad(60)).toBe('hace 1 h');
    expect(textoEdad(3 * H + 40)).toBe('hace 3 h');
    expect(textoEdad(24 * H - 1)).toBe('hace 23 h');
    expect(textoEdad(24 * H)).toBe('hace 1 d');
    expect(textoEdad(50 * H)).toBe('hace 2 d');
  });

  it('adds the local minutes elapsed since the API answered, never going back', () => {
    expect(edadActual(100, 1_000_000, 1_000_000 + 125_000)).toBe(102);
    expect(edadActual(100, 1_000_000, 999_000)).toBe(100);
  });
});

describe('sort and filter of the inbox', () => {
  const filas = [
    { id: 1, prioridad: 3, edad_minutos: 60 }, // verde
    { id: 2, prioridad: 2, edad_minutos: 30 * H }, // amarillo
    { id: 3, prioridad: 1, edad_minutos: 5 * H }, // rojo, younger
    { id: 4, prioridad: 2, edad_minutos: 60 * H }, // rojo, older
    { id: 5, prioridad: 1, edad_minutos: 60 }, // verde, same age as 1
  ];

  it('puts rojo, then amarillo, then verde first; older first, then by id', () => {
    expect(ordenarPorSemaforo(filas, (f) => f.edad_minutos).map((f) => f.id)).toEqual([4, 3, 2, 1, 5]);
  });

  it('does not mutate the input', () => {
    const copia = [...filas];
    ordenarPorSemaforo(filas, (f) => f.edad_minutos);
    expect(filas).toEqual(copia);
  });

  it('"Solo vencidas" keeps only rojo rows', () => {
    expect(soloVencidas(filas, (f) => f.edad_minutos).map((f) => f.id)).toEqual([3, 4]);
  });
});
