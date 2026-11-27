import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { ApiService } from '../../core/api.service';
import { ErrorSistema } from '../../core/errores';
import { TimelineComponent } from './timeline.component';

async function estabilizar(fixture: ComponentFixture<TimelineComponent>): Promise<void> {
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
}

describe('TimelineComponent load states', () => {
  it('a rejected load shows the error with Reintentar, and Reintentar loads again', async () => {
    const get = vi.fn<() => Promise<unknown>>(() => Promise.reject(new ErrorSistema({ message: 'No hay conexión con el servidor. Inténtalo de nuevo.' })));
    TestBed.configureTestingModule({
      imports: [TimelineComponent],
      providers: [provideRouter([]), { provide: ApiService, useValue: { get, getBlob: vi.fn() } }],
    });
    const fixture = TestBed.createComponent(TimelineComponent);
    await estabilizar(fixture);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('No se pudo cargar la actividad del día');

    get.mockImplementation(() => Promise.resolve({ fecha: '2026-11-19', eventos: [] }));
    [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('Reintentar'))!.click();
    await estabilizar(fixture);
    expect(get).toHaveBeenCalledTimes(2);
    expect(el.querySelector('[role="alert"]')).toBeNull();
  });
});
