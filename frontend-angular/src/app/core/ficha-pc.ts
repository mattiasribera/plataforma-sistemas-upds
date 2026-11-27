/**
 * Ficha de PC route: `/laboratorios/<lab code>/pc/<pc id>`.
 * The lab code is unique and readable; the PC goes by id because etiquetas are
 * not unique in the database and can be renamed, while a printed QR sticker must
 * keep working. A stale lab code (lab renamed) is corrected by the page itself.
 */
export function rutaFichaPc(codigoLab: string, pcId: number): string[] {
  return ['/laboratorios', codigoLab, 'pc', String(pcId)];
}

/** Absolute URL of a ficha (for the QR), on whatever domain the app is served from */
export function urlFichaPc(codigoLab: string, pcId: number): string {
  return `${window.location.origin}/laboratorios/${encodeURIComponent(codigoLab)}/pc/${pcId}`;
}
