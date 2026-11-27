import { provideRouter } from '@angular/router';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { GuiaSugerida, GuiasService } from '../../core/guias.service';
import { GuiasSugeridasComponent } from './guias-sugeridas.component';

const GUIAS = [{ id: 1, titulo: 'Reiniciar el proyector' }, { id: 2, titulo: 'Cambiar el cable HDMI' }] as GuiaSugerida[];

/** Renders the suggestions in selectable mode with `seleccionada` chosen; returns the toggles */
async function toggles(seleccionada: number | null): Promise<HTMLButtonElement[]> {
  TestBed.configureTestingModule({
    imports: [GuiasSugeridasComponent],
    providers: [provideRouter([]), { provide: GuiasService, useValue: { sugeridas: () => Promise.resolve(GUIAS) } }],
  });
  const fixture = TestBed.createComponent(GuiasSugeridasComponent);
  fixture.componentRef.setInput('seleccionable', true);
  fixture.componentRef.setInput('seleccionada', seleccionada);
  await fixture.whenStable();
  fixture.detectChanges();
  return [...fixture.nativeElement.querySelectorAll('button[aria-pressed]')] as HTMLButtonElement[];
}

describe('GuiasSugeridasComponent toggle', () => {
  it('shows the applied guide as a pressed toggle in the selected style, not a filled or disabled button', async () => {
    const [elegida, otra] = await toggles(1);
    expect(elegida.getAttribute('aria-pressed')).toBe('true');
    expect(elegida.classList).toContain('btn-alternar');
    expect(elegida.classList).not.toContain('btn-primario');
    expect(elegida.disabled).toBe(false);
    expect(elegida.textContent).toContain('Guía aplicada');
    expect(otra.getAttribute('aria-pressed')).toBe('false');
    expect(otra.classList).toContain('btn-alternar');
    expect(otra.textContent).toContain('Apliqué esta guía');
  });
});
