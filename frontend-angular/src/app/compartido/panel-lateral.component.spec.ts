import { Component, input, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfirmacionService } from '../core/confirmacion.service';
import { PanelesService } from '../core/paneles.service';
import { PanelLateralComponent } from './panel-lateral.component';

/** Stand-in for the lab detail: same selector and inputs, a title and one field */
@Component({
  selector: 'app-laboratorio-detalle',
  template: `<h2 id="panel-lateral-titulo">LAB-1</h2><input aria-label="Buscar">`,
})
class LaboratorioDetalleStub {
  readonly ambienteId = input<number>();
  readonly fecha = input<string>();
  readonly pestanaInicial = input<string>();
}

async function montar(): Promise<{ fixture: ComponentFixture<PanelLateralComponent>; el: HTMLElement; paneles: PanelesService; opener: HTMLButtonElement }> {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [PanelLateralComponent],
    providers: [{ provide: ConfirmacionService, useValue: { pedir: vi.fn(() => Promise.resolve(true)), actual: signal(null) } }],
  });
  TestBed.overrideComponent(PanelLateralComponent, { set: { imports: [LaboratorioDetalleStub] } });
  const opener = document.createElement('button');
  opener.textContent = 'Abrir';
  document.body.appendChild(opener);
  opener.focus();
  const fixture = TestBed.createComponent(PanelLateralComponent);
  document.body.appendChild(fixture.nativeElement);
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement, paneles: TestBed.inject(PanelesService), opener };
}

async function asentar(fixture: ComponentFixture<unknown>): Promise<void> {
  fixture.detectChanges();
  await fixture.whenStable();
  await new Promise((r) => setTimeout(r, 10));
  fixture.detectChanges();
}

describe('PanelLateralComponent dialog semantics and focus', () => {
  afterEach(() => document.body.replaceChildren());

  it('when open it is a modal dialog named by its title, and focus moves inside', async () => {
    const { fixture, el, paneles, opener } = await montar();
    expect(document.activeElement).toBe(opener);
    paneles.abrirLaboratorio(1, '2026-11-19');
    await asentar(fixture);
    const dialogo = el.querySelector<HTMLElement>('[role="dialog"]');
    expect(dialogo).not.toBeNull();
    expect(dialogo!.getAttribute('aria-modal')).toBe('true');
    const titulo = document.getElementById(dialogo!.getAttribute('aria-labelledby') ?? '');
    expect(titulo?.textContent).toBe('LAB-1');
    expect(dialogo!.contains(document.activeElement)).toBe(true);
  });

  it('on close focus returns to the element that had it before opening', async () => {
    const { fixture, el, paneles, opener } = await montar();
    paneles.abrirLaboratorio(1, '2026-11-19');
    await asentar(fixture);
    expect(el.querySelector('[role="dialog"]')!.contains(document.activeElement)).toBe(true);
    paneles.cerrar();
    await asentar(fixture);
    expect(document.activeElement).toBe(opener);
  });

  it('Escape still closes the lab detail', async () => {
    const { fixture, el, paneles } = await montar();
    paneles.abrirLaboratorio(1, '2026-11-19');
    await asentar(fixture);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await asentar(fixture);
    expect(paneles.actual()).toBeNull();
    expect(el.querySelector('app-laboratorio-detalle')).toBeNull();
  });
});
