/**
 * Error con mensaje en español a partir del error que devuelve la API
 * (`detail = {message, code, hint}`, códigos SQLSTATE de Postgres).
 */
export class ErrorSistema extends Error {
  /** Sugerencia que manda la base (campo HINT) */
  readonly sugerencia: string | null;
  /** Extra lines the API sends with the error (e.g. the row errors of a CSV import) */
  readonly detalles: readonly string[];
  /** HTTP status of the failed request (0: no connection); null when it did not come from HTTP */
  readonly estado: number | null;

  constructor(error: { message: string; hint?: string | null; code?: string; detalles?: readonly string[]; estado?: number }) {
    super(traducirError(error));
    this.sugerencia = error.hint ?? null;
    this.detalles = error.detalles ?? [];
    this.estado = error.estado ?? null;
  }
}

/** The API answered 404. A detail page shows "not found" only then; any other failure
 *  (no connection, server error) is a load error with a retry, not a missing record */
export function esNoEncontrado(e: unknown): boolean {
  return e instanceof ErrorSistema && e.estado === 404;
}

/** Traduce códigos de error comunes a mensajes entendibles */
function traducirError(error: { message: string; code?: string }): string {
  switch (error.code) {
    case '23505': return 'Ya existe un registro con esos datos (valor duplicado).';
    case '23503': return 'No se puede completar: el registro está siendo usado por otros datos.';
    case '42501': return 'No tienes permisos para realizar esta acción.';
    default: return error.message;
  }
}
