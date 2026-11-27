import { describe, expect, it } from 'vitest';
import { ErrorSistema } from './errores';

describe('ErrorSistema messages', () => {
  it('addresses the user as "tú" on a permission error', () => {
    expect(new ErrorSistema({ message: 'x', code: '42501' }).message).toBe('No tienes permisos para realizar esta acción.');
  });

  it('keeps the backend message for unknown codes', () => {
    expect(new ErrorSistema({ message: 'Algo pasó', code: 'P0001' }).message).toBe('Algo pasó');
  });
});
