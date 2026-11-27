import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../core/auth.service';
import { CuentaService, UsuarioCuenta } from '../../core/cuenta.service';
import { NotificacionesService } from '../../core/notificaciones.service';
import { PermisosService } from '../../core/permisos.service';
import { PerfilComponent } from './perfil.component';

const USUARIO: UsuarioCuenta = { id: 9, display_name: 'Ana Pérez', especialidad: 'Redes', role: 'Tecnico', estado_actual: 'disponible' };

async function montar(editaUsuarios: boolean) {
  TestBed.resetTestingModule();
  const cuenta = { miUsuario: vi.fn(() => Promise.resolve(USUARIO)), guardarEspecialidad: vi.fn(() => Promise.resolve()) };
  TestBed.configureTestingModule({
    imports: [PerfilComponent],
    providers: [
      { provide: AuthService, useValue: { perfil: signal({ correo: 'ana@upds.edu.bo' }) } },
      { provide: CuentaService, useValue: cuenta },
      { provide: NotificacionesService, useValue: { exito: vi.fn(), error: vi.fn() } },
      { provide: PermisosService, useValue: { puedeEditar: (m: string) => editaUsuarios && m === 'usuarios' } },
    ],
  });
  const fixture = TestBed.createComponent(PerfilComponent);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return { elemento: fixture.nativeElement as HTMLElement, cuenta };
}

describe('PerfilComponent especialidad', () => {
  it('lets a user with usuarios editar change it', async () => {
    const { elemento } = await montar(true);
    expect(elemento.querySelector('#perfil-especialidad')).not.toBeNull();
  });

  it('shows it read-only to everyone else (the API answers 403)', async () => {
    const { elemento } = await montar(false);
    expect(elemento.querySelector('#perfil-especialidad')).toBeNull();
    expect(elemento.textContent).toContain('La asigna el administrador');
    expect(elemento.textContent).toContain('Redes');
  });
});
