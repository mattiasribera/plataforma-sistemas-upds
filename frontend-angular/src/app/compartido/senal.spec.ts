import { debeSenalar } from './senal';

describe('one-off signals on live data', () => {
  it('never fires on the first known value', () => {
    expect(debeSenalar(undefined, 5, 'sube')).toBe(false);
    expect(debeSenalar(null, 5, 'sube')).toBe(false);
    expect(debeSenalar(undefined, 'rojo', 'empeora')).toBe(false);
  });

  it('fires when a count goes up, not when it stays or goes down', () => {
    expect(debeSenalar(2, 3, 'sube')).toBe(true);
    expect(debeSenalar(3, 3, 'sube')).toBe(false);
    expect(debeSenalar(3, 0, 'sube')).toBe(false);
    expect(debeSenalar(3, null, 'sube')).toBe(false);
  });

  it('fires when a lab gets worse (to yellow or red), not when it recovers', () => {
    expect(debeSenalar('verde', 'amarillo', 'empeora')).toBe(true);
    expect(debeSenalar('verde', 'rojo', 'empeora')).toBe(true);
    expect(debeSenalar('amarillo', 'rojo', 'empeora')).toBe(true);
    expect(debeSenalar('rojo', 'rojo', 'empeora')).toBe(false);
    expect(debeSenalar('rojo', 'amarillo', 'empeora')).toBe(false);
    expect(debeSenalar('amarillo', 'verde', 'empeora')).toBe(false);
  });
});
