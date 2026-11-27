import { describe, expect, it } from 'vitest';
import { alternarId, parametrosSugeridas } from './guias-sugeridas';

describe('suggested guides (pure rules)', () => {
  it('asks nothing without criteria', () => {
    expect(parametrosSugeridas({})).toBeNull();
    expect(parametrosSugeridas({ fallas: [], categoria: null, categoriaSoporte: '', q: '   ' })).toBeNull();
  });

  it('sends the fallas sorted and without repeats, and trims the text', () => {
    expect(parametrosSugeridas({ fallas: [3, 1, 3] })).toEqual({ fallas: '1,3' });
    expect(parametrosSugeridas({ q: '  pantalla azul ' })).toEqual({ q: 'pantalla azul' });
  });

  it('combines the lab and Soporte categories with the fallas', () => {
    expect(parametrosSugeridas({ fallas: [2], categoria: 'correctivo', categoriaSoporte: 'Hardware' }))
      .toEqual({ fallas: '2', categoria: 'correctivo', categoria_soporte: 'Hardware' });
  });

  it('toggles an id in a list (guide form pickers)', () => {
    expect(alternarId([1, 2], 2)).toEqual([1]);
    expect(alternarId([1], 3)).toEqual([1, 3]);
  });
});
