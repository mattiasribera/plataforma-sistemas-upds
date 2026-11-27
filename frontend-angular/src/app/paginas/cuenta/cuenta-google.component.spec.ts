import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../core/auth.service';
import { CARGAR_GIS, ConfigLogin, GoogleAccountsId } from '../../core/google-login';
import { Perfil } from '../../core/modelos';
import { NotificacionesService } from '../../core/notificaciones.service';
import { ConfirmacionService } from '../../core/confirmacion.service';
import { CuentaGoogleComponent } from './cuenta-google.component';

const HABILITADO: ConfigLogin = { googleClientId: 'abc.apps.googleusercontent.com', googleHabilitado: true };
const BASE: Perfil = { id: 'p1', nombre_completo: 'Técnico Uno', correo: 'tecnico@upds.edu.bo', rol: 'tecnico', role: 'Tecnico', activo: true };

async function montar(googleEmail: string | null, config: ConfigLogin = HABILITADO) {
  TestBed.resetTestingModule();
  const gis = { initialize: vi.fn(), renderButton: vi.fn() };
  const perfil = signal<Perfil | null>({ ...BASE, google_email: googleEmail });
  const auth = {
    perfil,
    configLogin: vi.fn(() => Promise.resolve(config)),
    vincularGoogle: vi.fn(async (_c: string) => perfil.update((p) => (p ? { ...p, google_email: 'yo@example.com' } : p))),
    desvincularGoogle: vi.fn(async () => perfil.update((p) => (p ? { ...p, google_email: null } : p))),
  };
  const notificaciones = { exito: vi.fn(), error: vi.fn(), aviso: vi.fn() };
  TestBed.configureTestingModule({
    imports: [CuentaGoogleComponent],
    providers: [
      { provide: AuthService, useValue: auth },
      { provide: NotificacionesService, useValue: notificaciones },
      { provide: ConfirmacionService, useValue: { pedir: vi.fn(() => Promise.resolve(true)) } },
      { provide: CARGAR_GIS, useValue: () => Promise.resolve(gis as unknown as GoogleAccountsId) },
    ],
  });
  const fixture = TestBed.createComponent(CuentaGoogleComponent);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return { fixture, auth, gis, notificaciones, elemento: fixture.nativeElement as HTMLElement };
}

describe('CuentaGoogleComponent', () => {
  it('shows the linked Google email and unlinks it', async () => {
    const { elemento, auth, gis, fixture } = await montar('yo@example.com');
    expect(elemento.textContent).toContain('yo@example.com');
    expect(gis.renderButton).not.toHaveBeenCalled();
    const boton = [...elemento.querySelectorAll('button')].find((b) => b.textContent?.includes('Desvincular'));
    boton?.click();
    await vi.waitFor(() => expect(auth.desvincularGoogle).toHaveBeenCalled());
    fixture.detectChanges();
    expect(elemento.textContent).toContain('No tienes una cuenta de Google vinculada');
  });

  it('renders the Google button when unlinked and links with its credential', async () => {
    const { auth, gis, notificaciones } = await montar(null);
    await vi.waitFor(() => expect(gis.renderButton).toHaveBeenCalled());
    expect(gis.initialize).toHaveBeenCalledWith(expect.objectContaining({ client_id: HABILITADO.googleClientId, context: 'use' }));
    const opciones = gis.initialize.mock.calls[0][0] as { callback: (r: { credential?: string }) => void };
    opciones.callback({ credential: 'token-google' });
    await vi.waitFor(() => expect(auth.vincularGoogle).toHaveBeenCalledWith('token-google'));
    expect(notificaciones.exito).toHaveBeenCalled();
  });

  it('shows the refusal reason when linking fails', async () => {
    const { auth, gis, elemento, fixture } = await montar(null);
    auth.vincularGoogle.mockRejectedValueOnce(new Error('Esa cuenta de Google ya está vinculada a otro usuario.'));
    await vi.waitFor(() => expect(gis.initialize).toHaveBeenCalled());
    const opciones = gis.initialize.mock.calls[0][0] as { callback: (r: { credential?: string }) => void };
    opciones.callback({ credential: 'token-google' });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(elemento.textContent).toContain('ya está vinculada a otro usuario');
    });
  });

  it('explains when Google is not available', async () => {
    const { elemento, gis } = await montar(null, { googleClientId: '', googleHabilitado: false });
    expect(gis.renderButton).not.toHaveBeenCalled();
    expect(elemento.textContent).toContain('no está disponible');
  });
});
