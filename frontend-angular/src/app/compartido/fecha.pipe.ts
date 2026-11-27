import { Pipe, PipeTransform } from '@angular/core';
import { EstiloFecha, formatoFecha } from '../core/fechas';

/**
 * Shared date pipe: `{{ x | fecha }}` → 08/10/2026, `{{ x | fecha: 'fechaHora' }}` → 08/10/2026 14:30.
 * Styles and the dd/mm rule are documented on `formatoFecha` (core/fechas.ts).
 */
@Pipe({ name: 'fecha' })
export class FechaPipe implements PipeTransform {
  transform(valor: string | Date | null | undefined, estilo: EstiloFecha = 'fecha'): string {
    return formatoFecha(valor, estilo);
  }
}
