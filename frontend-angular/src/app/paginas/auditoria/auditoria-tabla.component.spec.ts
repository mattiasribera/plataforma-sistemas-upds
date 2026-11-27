import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { CambioAuditoria } from '../../core/auditoria.service';
import { AuditoriaTablaComponent } from './auditoria-tabla.component';

function fila(id: number, nombre: string, esDeveloper: boolean): CambioAuditoria {
  return {
    id,
    fecha: '2026-11-13T10:00:00Z',
    usuario_email: `${nombre}@upds.local`,
    usuario_nombre: nombre,
    rol: 'Tecnico',
    accion: 'editar',
    entidad: 'permisos',
    entidad_id: null,
    detalle: null,
    es_developer: esDeveloper,
  };
}

function quien(filas: CambioAuditoria[]): string[] {
  TestBed.resetTestingModule();
  const fixture = TestBed.createComponent(AuditoriaTablaComponent);
  fixture.componentRef.setInput('filas', filas);
  fixture.detectChanges();
  const celdas = fixture.nativeElement.querySelectorAll('td[data-etiqueta="Quién"]') as NodeListOf<HTMLElement>;
  return Array.from(celdas, (c) => c.textContent!.replace(/\s+/g, ' ').trim());
}

describe('AuditoriaTablaComponent', () => {
  it('shows a developer action as "<name> (developer)" and a plain one without it', () => {
    const [dev, tecnico] = quien([fila(1, 'rodrigo', true), fila(2, 'ana', false)]);
    expect(dev).toContain('rodrigo (developer)');
    expect(tecnico).toContain('ana');
    expect(tecnico).not.toContain('developer');
  });
});
