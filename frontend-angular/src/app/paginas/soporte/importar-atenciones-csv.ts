/**
 * Pure helpers of the legacy CSV import of Soporte attentions
 * (`POST /api/atenciones/import-csv`, parsed by `app/services/csv_import.py`).
 */

/** One column, in the position the API reads it (';'-separated CSV with standard quoting; the header text is ignored) */
export interface ColumnaCsv {
  nombre: string;
  ejemplo: string;
  ayuda: string;
}

/** The API reads columns by position: the order is the contract, the names are only a guide */
export const COLUMNAS_CSV_ATENCIONES: readonly ColumnaCsv[] = [
  { nombre: 'N', ejemplo: '1', ayuda: 'Número entero; las filas sin número se informan como error' },
  { nombre: 'Fecha', ejemplo: '', ayuda: 'DD/MM/AAAA; vacía o inválida = hoy' },
  { nombre: 'Área', ejemplo: 'Biblioteca', ayuda: 'Obligatoria; nombre exacto del área para enlazarla' },
  { nombre: 'Solicitante', ejemplo: 'DOC', ayuda: 'ADM, BEC, DOC o EST (otro = ADM)' },
  { nombre: 'Medio', ejemplo: 'Presencial', ayuda: 'Presencial, Interno, WhatsApp o E-ticket (otro = Interno)' },
  { nombre: 'Categoría', ejemplo: 'Software', ayuda: 'Categoría de soporte (desconocida = Otros)' },
  { nombre: 'Descripción', ejemplo: 'No abre el sistema académico', ayuda: 'Obligatoria' },
  { nombre: 'Solución', ejemplo: 'Se reinstaló el navegador', ayuda: 'Obligatoria' },
  { nombre: 'Observaciones', ejemplo: 'N/A', ayuda: 'Opcional; vacía o N/A = sin dato' },
  { nombre: 'Enlace', ejemplo: 'N/A', ayuda: 'Opcional; vacío o N/A = sin dato' },
];

function ddmmaaaa(fecha: Date): string {
  const dos = (n: number) => String(n).padStart(2, '0');
  return `${dos(fecha.getDate())}/${dos(fecha.getMonth() + 1)}/${fecha.getFullYear()}`;
}

/**
 * Template text: UTF-8 BOM (so Excel opens it as UTF-8; the API reads UTF-8 with or without BOM
 * and falls back to Latin-1), header and one example row. The example needs no quoting.
 */
export function plantillaCsvAtenciones(hoy = new Date()): string {
  const cabecera = COLUMNAS_CSV_ATENCIONES.map((c) => c.nombre).join(';');
  const ejemplo = COLUMNAS_CSV_ATENCIONES.map((c) => (c.nombre === 'Fecha' ? ddmmaaaa(hoy) : c.ejemplo)).join(';');
  return '﻿' + cabecera + '\r\n' + ejemplo + '\r\n';
}

/** One row message of the import, with its CSV line when the API gives it */
export interface ErrorFilaCsv {
  fila: number | null;
  mensaje: string;
}

/** "Línea 3: faltan campos obligatorios" -> { fila: 3, mensaje: 'faltan campos obligatorios' } */
export function erroresPorFila(errores: readonly string[] | null | undefined): ErrorFilaCsv[] {
  return (errores ?? []).map((texto) => {
    const m = /^L[ií]nea (\d+):\s*(.*)$/.exec(texto);
    return m ? { fila: Number(m[1]), mensaje: m[2] } : { fila: null, mensaje: texto };
  });
}
