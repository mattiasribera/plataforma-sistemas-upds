import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { ErrorSistema } from '../../core/errores';
import { NotificacionesService } from '../../core/notificaciones.service';
import { SoporteService } from '../../core/soporte.service';
import { ImportarAtencionesCsvComponent } from './importar-atenciones-csv.component';
import { COLUMNAS_CSV_ATENCIONES, erroresPorFila, plantillaCsvAtenciones } from './importar-atenciones-csv';

describe('CSV template of Soporte attentions', () => {
  it('has a BOM, the header in the order the API reads and an unquoted example row', () => {
    const texto = plantillaCsvAtenciones();
    expect(texto.startsWith('﻿')).toBe(true);
    const [cabecera, ejemplo] = texto.slice(1).split('\r\n');
    expect(cabecera.split(';')).toEqual(COLUMNAS_CSV_ATENCIONES.map((c) => c.nombre));
    const campos = ejemplo.split(';');
    expect(campos).toHaveLength(COLUMNAS_CSV_ATENCIONES.length);
    // The API skips a row whose first field is not an integer, so nothing may be quoted
    expect(Number.isInteger(Number(campos[0]))).toBe(true);
    expect(ejemplo).not.toContain('"');
    expect(campos[1]).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
  });
});

describe('row errors of the import', () => {
  it('splits "Línea N: msg" into row and message and keeps unknown lines whole', () => {
    expect(erroresPorFila(['Línea 3: faltan campos obligatorios', 'algo raro'])).toEqual([
      { fila: 3, mensaje: 'faltan campos obligatorios' },
      { fila: null, mensaje: 'algo raro' },
    ]);
    expect(erroresPorFila(null)).toEqual([]);
  });
});

function montar(importarCsv: ReturnType<typeof vi.fn>) {
  const error = vi.fn();
  TestBed.configureTestingModule({
    imports: [ImportarAtencionesCsvComponent],
    providers: [
      { provide: SoporteService, useValue: { importarCsv } },
      { provide: NotificacionesService, useValue: { exito: vi.fn(), error } },
    ],
  });
  const fixture = TestBed.createComponent(ImportarAtencionesCsvComponent);
  fixture.detectChanges();
  const archivo = new File(['x'], 'carga.csv', { type: 'text/csv' });
  const input = fixture.nativeElement.querySelector('input[type=file]') as HTMLInputElement;
  Object.defineProperty(input, 'files', { value: [archivo] });
  input.dispatchEvent(new Event('change'));
  fixture.detectChanges();
  return { fixture, archivo, error };
}

describe('ImportarAtencionesCsvComponent', () => {
  it('uploads the chosen file and shows created rows and row errors, then emits the count', async () => {
    const importarCsv = vi.fn().mockResolvedValue({ registros_insertados: 4, errores: ['Línea 5: categoría inválida \'X\', se usará \'Otros\''] });
    const { fixture, archivo } = montar(importarCsv);
    const emitidos: number[] = [];
    fixture.componentInstance.importado.subscribe((n) => emitidos.push(n));
    (fixture.nativeElement.querySelector('button[data-accion=importar]') as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(importarCsv).toHaveBeenCalledWith(archivo);
    const texto = fixture.nativeElement.textContent as string;
    expect(texto).toContain('4 atenciones importadas');
    expect(texto).toContain('5');
    expect(texto).toContain('categoría inválida');
    expect(emitidos).toEqual([4]);
  });

  it('lists the row errors the API sends when no row could be imported', async () => {
    const rechazo = new ErrorSistema({ message: 'No se encontraron registros válidos en el CSV.', detalles: ['Línea 2: faltan campos obligatorios'] });
    const { fixture, error } = montar(vi.fn().mockRejectedValue(rechazo));
    (fixture.nativeElement.querySelector('button[data-accion=importar]') as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();
    const texto = fixture.nativeElement.textContent as string;
    expect(texto).toContain('No se encontraron registros válidos');
    expect(texto).toContain('faltan campos obligatorios');
    expect(error).not.toHaveBeenCalled();
  });
});
