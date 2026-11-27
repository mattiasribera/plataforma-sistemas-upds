import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { AsignacionesService } from '../../core/asignaciones.service';
import { AuthService } from '../../core/auth.service';
import { CatalogosService } from '../../core/catalogos.service';
import { ConfirmacionService } from '../../core/confirmacion.service';
import { NotificacionesService } from '../../core/notificaciones.service';
import { PanelesService } from '../../core/paneles.service';
import { ReservasListaComponent } from './reservas-lista.component';

const TIPOS = [
  { id: 1, codigo: 'EVENTO', nombre: 'Evento', color: '#2563eb' },
  { id: 2, codigo: 'DEFENSA', nombre: 'Defensa', color: '#7c3aed' },
  { id: 3, codigo: 'MANTENIMIENTO', nombre: 'Mantenimiento', color: '#ea580c' },
];
const futuro = { fecha: '2999-01-01', hora_inicio: '08:00:00', hora_fin: '10:00:00' };
const RESERVAS = [
  { id: 1, tipo_id: 1, titulo: 'Feria de ciencias', horarios: [futuro] },
  { id: 2, tipo_id: 2, titulo: 'Defensa de tesis', horarios: [futuro] },
  { id: 3, tipo_id: 3, titulo: 'Formateo de equipos', horarios: [futuro] },
];

async function montar(esDecano: boolean): Promise<string> {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [ReservasListaComponent],
    providers: [
      { provide: AuthService, useValue: { esDecano: signal(esDecano), puedeEditar: signal(true) } },
      { provide: CatalogosService, useValue: { tiposReserva: signal(TIPOS), codigoAmbiente: () => 'LAB-1' } },
      { provide: PanelesService, useValue: { cambios: signal(0), abrirReserva: vi.fn(), notificarCambio: vi.fn() } },
      { provide: AsignacionesService, useValue: { listarReservas: vi.fn(() => Promise.resolve(structuredClone(RESERVAS))) } },
      { provide: NotificacionesService, useValue: { error: vi.fn(), exito: vi.fn() } },
      { provide: ConfirmacionService, useValue: { confirmar: vi.fn() } },
    ],
  });
  const fixture = TestBed.createComponent(ReservasListaComponent);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return (fixture.nativeElement as HTMLElement).textContent ?? '';
}

describe('ReservasListaComponent', () => {
  it('the Decano sees no Mantenimiento: no events, no type filter option, no create button', async () => {
    const texto = await montar(true);
    expect(texto).toContain('Feria de ciencias');
    expect(texto).toContain('Defensa de tesis');
    expect(texto).not.toContain('Formateo de equipos');
    expect(texto).not.toContain('Mantenimiento');
  });

  it('other roles still see Mantenimiento events and type', async () => {
    const texto = await montar(false);
    expect(texto).toContain('Formateo de equipos');
    expect(texto).toContain('Mantenimiento');
  });
});
