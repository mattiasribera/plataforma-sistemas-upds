import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { AuthService } from '../../core/auth.service';
import { PermisosService } from '../../core/permisos.service';
import { RegistrosComponent } from './registros.component';

function secciones(esDecano: boolean, reporteSemanal = true): string {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [RegistrosComponent],
    providers: [
      provideRouter([]),
      { provide: AuthService, useValue: { esDecano: signal(esDecano) } },
      { provide: PermisosService, useValue: { reporteSemanal: signal(reporteSemanal) } },
    ],
  });
  const fixture = TestBed.createComponent(RegistrosComponent);
  fixture.detectChanges();
  return (fixture.nativeElement as HTMLElement).textContent ?? '';
}

describe('RegistrosComponent', () => {
  it('the Decano gets every section but Conflictos and Reporte semanal', () => {
    const texto = secciones(true);
    expect(texto).toContain('Asignaciones');
    expect(texto).toContain('Cesiones');
    expect(texto).toContain('Eventos y defensas');
    expect(texto).not.toContain('Conflictos');
    expect(texto).not.toContain('Reporte semanal');
  });

  it('other roles keep Conflictos, and Reporte semanal when they pass its guard', () => {
    expect(secciones(false)).toContain('Conflictos');
    expect(secciones(false)).toContain('Reporte semanal');
    expect(secciones(false, false)).not.toContain('Reporte semanal');
  });
});
