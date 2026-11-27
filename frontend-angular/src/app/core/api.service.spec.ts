import { HttpErrorResponse } from '@angular/common/http';
import { describe, expect, it } from 'vitest';
import { toErrorSistema } from './api.service';
import { ErrorSistema, esNoEncontrado } from './errores';

describe('toErrorSistema', () => {
  it('reads `{error, errores}` details (CSV import) as message plus detail lines', () => {
    const e = toErrorSistema(new HttpErrorResponse({
      status: 400, error: { detail: { error: 'No se encontraron registros válidos en el CSV.', errores: ['Línea 2: faltan campos obligatorios'] } },
    }));
    expect(e).toBeInstanceOf(ErrorSistema);
    expect((e as ErrorSistema).message).toBe('No se encontraron registros válidos en el CSV.');
    expect((e as ErrorSistema).detalles).toEqual(['Línea 2: faltan campos obligatorios']);
  });

  it.each([
    ['a structured detail', 404, { detail: { message: 'Acta no encontrada' } }],
    ['a plain-string detail', 404, { detail: 'PC no encontrada' }],
    ['no detail', 500, null],
    ['no connection', 0, null],
  ])('keeps the HTTP status on the error (%s)', (_caso, status, error) => {
    const e = toErrorSistema(new HttpErrorResponse({ status, error }));
    expect((e as ErrorSistema).estado).toBe(status);
  });
});

describe('esNoEncontrado', () => {
  it('is true only for an API 404, so a network or server error is not read as "not found"', () => {
    expect(esNoEncontrado(toErrorSistema(new HttpErrorResponse({ status: 404, error: { detail: 'No existe' } })))).toBe(true);
    expect(esNoEncontrado(toErrorSistema(new HttpErrorResponse({ status: 0 })))).toBe(false);
    expect(esNoEncontrado(toErrorSistema(new HttpErrorResponse({ status: 500 })))).toBe(false);
    expect(esNoEncontrado(new Error('x'))).toBe(false);
    expect(esNoEncontrado(null)).toBe(false);
  });
});
