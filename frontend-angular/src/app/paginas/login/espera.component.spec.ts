import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthService, EstadoCorreo, SolicitudEnEspera } from '../../core/auth.service';
import { Perfil } from '../../core/modelos';
import { avisoTrasRevision, EsperaComponent } from './espera.component';

const INVITADO: Perfil = { id: 'p1', nombre_completo: 'Ana Nueva', correo: 'ana@example.com', rol: 'invitado', role: 'Invitado', activo: true };

function montar(despues: Perfil | null) {
  TestBed.resetTestingModule();
  const perfil = signal<Perfil | null>(INVITADO);
  const auth = {
    perfil,
    esInvitado: () => perfil()?.role === 'Invitado',
    recargarPerfil: vi.fn(async () => perfil.set(despues)),
    cerrarSesion: vi.fn(async () => perfil.set(null)),
  };
  TestBed.configureTestingModule({
    imports: [EsperaComponent],
    providers: [provideRouter([]), { provide: AuthService, useValue: auth }],
  });
  const router = TestBed.inject(Router);
  vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
  const fixture = TestBed.createComponent(EsperaComponent);
  fixture.detectChanges();
  return { fixture, auth, router, elemento: fixture.nativeElement as HTMLElement };
}

function boton(elemento: HTMLElement, texto: string): HTMLButtonElement {
  const encontrado = [...elemento.querySelectorAll('button')].find((b) => b.textContent?.includes(texto));
  if (!encontrado) throw new Error(`no button ${texto}`);
  return encontrado;
}

describe('EsperaComponent', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('shows the account email and asks to tell the encargado', () => {
    const { elemento } = montar(INVITADO);
    expect(elemento.textContent).toContain('ana@example.com');
    expect(elemento.textContent).toContain('Avisa a tu encargado');
  });

  it('"Revisar ahora" stays while still Invitado', async () => {
    const { elemento, auth, router } = montar(INVITADO);
    boton(elemento, 'Revisar ahora').click();
    await vi.waitFor(() => expect(auth.recargarPerfil).toHaveBeenCalled());
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('enters the app once the role changed', async () => {
    const { elemento, router } = montar({ ...INVITADO, role: 'Auxiliar', rol: 'auxiliar' });
    boton(elemento, 'Revisar ahora').click();
    await vi.waitFor(() => expect(router.navigateByUrl).toHaveBeenCalledWith('/'));
  });

  it('goes to the login when the session was revoked (role change bumps the token version)', async () => {
    const { elemento, router } = montar(null);
    boton(elemento, 'Revisar ahora').click();
    await vi.waitFor(() => expect(router.navigateByUrl).toHaveBeenCalledWith('/login'));
  });

  it('"Cerrar sesión" signs out', async () => {
    const { elemento, auth, router } = montar(INVITADO);
    boton(elemento, 'Cerrar sesión').click();
    await vi.waitFor(() => expect(router.navigateByUrl).toHaveBeenCalledWith('/login'));
    expect(auth.cerrarSesion).toHaveBeenCalled();
  });
});

const SOLICITUD: SolicitudEnEspera = { correo: 'nuevo@example.com', nombre: 'Ana Nueva', recien: true };

/** A request from the login form: no session, the page watches the email */
function montarSinSesion(estado: EstadoCorreo | Error, solicitud: SolicitudEnEspera = SOLICITUD) {
  TestBed.resetTestingModule();
  const auth = {
    perfil: signal<Perfil | null>(null),
    esInvitado: () => false,
    solicitudEnEspera: vi.fn(() => solicitud),
    recordarSolicitud: vi.fn(),
    olvidarSolicitud: vi.fn(),
    dejarAvisoLogin: vi.fn(),
    verificarCorreo: vi.fn(() => (estado instanceof Error ? Promise.reject(estado) : Promise.resolve(estado))),
    recargarPerfil: vi.fn(),
    cerrarSesion: vi.fn(),
  };
  TestBed.configureTestingModule({
    imports: [EsperaComponent],
    providers: [provideRouter([]), { provide: AuthService, useValue: auth }],
  });
  const router = TestBed.inject(Router);
  vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
  const fixture = TestBed.createComponent(EsperaComponent);
  fixture.detectChanges();
  return { fixture, auth, router, elemento: fixture.nativeElement as HTMLElement };
}

describe('EsperaComponent without a session (account requested from the login)', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('shows the request once as sent, with its name and email, and offers another email', () => {
    const { elemento, auth } = montarSinSesion('espera');
    expect(elemento.querySelector('[data-solicitud-enviada]')?.textContent).toContain('Solicitud enviada');
    expect(elemento.textContent).toContain('Ana Nueva');
    expect(elemento.textContent).toContain('nuevo@example.com');
    expect(elemento.textContent).toContain('Usar otro correo');
    expect(elemento.textContent).not.toContain('Cerrar sesión');
    expect(auth.recordarSolicitud).toHaveBeenCalledWith({ ...SOLICITUD, recien: false });
  });

  it('does not repeat "Solicitud enviada" on a later visit', () => {
    const { elemento } = montarSinSesion('espera', { ...SOLICITUD, recien: false });
    expect(elemento.querySelector('[data-solicitud-enviada]')).toBeNull();
  });

  it('stays while the email still waits, and on a network error', async () => {
    for (const estado of ['espera', new Error('offline')] as const) {
      const { elemento, auth, router } = montarSinSesion(estado);
      boton(elemento, 'Revisar ahora').click();
      await vi.waitFor(() => expect(auth.verificarCorreo).toHaveBeenCalledWith('nuevo@example.com'));
      expect(router.navigateByUrl).not.toHaveBeenCalled();
      expect(auth.recargarPerfil).not.toHaveBeenCalled();
    }
  });

  it('goes to the login with a notice once the request was reviewed', async () => {
    const { elemento, auth, router } = montarSinSesion('google');
    boton(elemento, 'Revisar ahora').click();
    await vi.waitFor(() => expect(router.navigateByUrl).toHaveBeenCalledWith('/login'));
    expect(auth.olvidarSolicitud).toHaveBeenCalled();
    expect(auth.dejarAvisoLogin).toHaveBeenCalledWith('Ya revisaron tu cuenta. Entra con Google usando este correo.');
  });

  it('"Usar otro correo" forgets the request and goes back to the login', async () => {
    const { elemento, auth, router } = montarSinSesion('espera');
    boton(elemento, 'Usar otro correo').click();
    await vi.waitFor(() => expect(router.navigateByUrl).toHaveBeenCalledWith('/login'));
    expect(auth.olvidarSolicitud).toHaveBeenCalled();
  });

  it('has a notice for every way a request stops waiting', () => {
    expect(avisoTrasRevision('password')).toContain('contraseña que te asignaron');
    expect(avisoTrasRevision('sin_acceso')).toContain('no fue aprobada');
    expect(avisoTrasRevision('nueva')).toContain('Puedes enviar otra');
  });
});
