import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { Sugerencia } from '../../core/sugerencias.service';
import { SugerenciasListaComponent } from './sugerencias-lista.component';

const base: Sugerencia = { id: 1, usuario_id: 7, autor: 'Ana', texto: 'Más sillas', estado: 'pendiente', fecha: '2026-10-16T10:00:00' };

function montar(sugerencias: Sugerencia[], puedeGestionar: boolean) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ imports: [SugerenciasListaComponent] });
  const fixture = TestBed.createComponent(SugerenciasListaComponent);
  fixture.componentRef.setInput('sugerencias', sugerencias);
  fixture.componentRef.setInput('puedeGestionar', puedeGestionar);
  const cambios: { id: number; estado: string }[] = [];
  fixture.componentInstance.cambiarEstado.subscribe((c) => cambios.push(c));
  fixture.detectChanges();
  const elemento = fixture.nativeElement as HTMLElement;
  const botones = () => [...elemento.querySelectorAll('button')];
  return { elemento, botones, cambios };
}

describe('SugerenciasListaComponent', () => {
  it('hides the state actions without sugerencias editar', () => {
    const { botones } = montar([base], false);
    expect(botones()).toHaveLength(0);
  });

  it('lets an editor mark a pending suggestion as revisada or descartada', () => {
    const { botones, cambios } = montar([base], true);
    expect(botones().map((b) => b.textContent?.trim())).toEqual(['Marcar revisada', 'Descartar']);
    botones()[0].click();
    botones()[1].click();
    expect(cambios).toEqual([{ id: 1, estado: 'revisada' }, { id: 1, estado: 'descartada' }]);
  });

  it('offers only the other state once a suggestion is closed', () => {
    const { botones, cambios } = montar([{ ...base, id: 2, estado: 'revisada' }], true);
    expect(botones().map((b) => b.textContent?.trim())).toEqual(['Descartar']);
    botones()[0].click();
    expect(cambios).toEqual([{ id: 2, estado: 'descartada' }]);
  });
});
