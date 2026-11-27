import { afterEach, describe, expect, it } from 'vitest';
import {
  CONFIG_SIN_GOOGLE,
  GIS_SCRIPT_URL,
  avisoTrasSesionExpirada,
  cargarGis,
  mensajeErrorGoogle,
  mensajeErrorVincular,
  parsearConfigLogin,
  temaBotonGoogle,
} from './google-login';

describe('parsearConfigLogin', () => {
  it('reads the backend config', () => {
    expect(parsearConfigLogin({ google_client_id: ' abc.apps.googleusercontent.com ', google_enabled: true })).toEqual({
      googleClientId: 'abc.apps.googleusercontent.com',
      googleHabilitado: true,
    });
  });

  it('hides Google when disabled, without a client id or with an unexpected shape', () => {
    expect(parsearConfigLogin({ google_client_id: 'abc', google_enabled: false }).googleHabilitado).toBe(false);
    expect(parsearConfigLogin({ google_client_id: '', google_enabled: true }).googleHabilitado).toBe(false);
    expect(parsearConfigLogin({ google_client_id: 42, google_enabled: true }).googleHabilitado).toBe(false);
    expect(parsearConfigLogin({ google_client_id: 'abc', google_enabled: 'true' }).googleHabilitado).toBe(false);
    expect(parsearConfigLogin(null)).toEqual(CONFIG_SIN_GOOGLE);
    expect(parsearConfigLogin('x')).toEqual(CONFIG_SIN_GOOGLE);
  });

  it('reads the demo flag only when it is exactly true', () => {
    expect(parsearConfigLogin({ google_client_id: 'abc', google_enabled: false, demo: true }).demo).toBe(true);
    expect(parsearConfigLogin({ google_client_id: 'abc', google_enabled: true, demo: true }).demo).toBe(true);
    expect(parsearConfigLogin({ google_client_id: 'abc', google_enabled: true, demo: 'true' })).not.toHaveProperty('demo');
    expect(parsearConfigLogin({ google_client_id: 'abc', google_enabled: true })).not.toHaveProperty('demo');
  });
});

describe('mensajeErrorGoogle', () => {
  it('never shows which token check failed (401)', () => {
    expect(mensajeErrorGoogle(401, 'aud mismatch')).toBe('No se pudo verificar tu cuenta de Google. Inténtalo de nuevo.');
  });

  it('shows the backend reason for 403, with a fallback', () => {
    expect(mensajeErrorGoogle(403, 'Usuario desactivado')).toBe('Usuario desactivado');
    expect(mensajeErrorGoogle(403, null)).toBe('No tienes acceso. Pide al Encargado o a la Jefatura que te habilite.');
  });

  it('explains a disabled login and a network failure', () => {
    expect(mensajeErrorGoogle(404, null)).toBe('El inicio de sesión con Google no está disponible.');
    expect(mensajeErrorGoogle(0, null)).toBe('No se pudo conectar con el servidor.');
    expect(mensajeErrorGoogle(500, 'Falla interna')).toBe('Falla interna');
  });
});

describe('temaBotonGoogle', () => {
  it('follows the app color mode', () => {
    expect(temaBotonGoogle(false)).toBe('outline');
    expect(temaBotonGoogle(true)).toBe('filled_black');
  });
});

describe('cargarGis', () => {
  afterEach(() => {
    document.getElementById('gis-cliente')?.remove();
    delete (window as { google?: unknown }).google;
  });

  it('adds the GIS script once, async, and resolves with google.accounts.id', async () => {
    const promesa = cargarGis(document, 1000);
    const scripts = document.querySelectorAll(`script[src="${GIS_SCRIPT_URL}"]`);
    expect(scripts.length).toBe(1);
    const script = scripts[0] as HTMLScriptElement;
    expect(script.async).toBe(true);
    const id = { initialize: () => undefined, renderButton: () => undefined };
    (window as { google?: unknown }).google = { accounts: { id } };
    script.dispatchEvent(new Event('load'));
    await expect(promesa).resolves.toBe(id);
  });

  it('rejects when the script cannot load (offline) so the button stays hidden', async () => {
    const promesa = cargarGis(document, 1000);
    document.getElementById('gis-cliente')?.dispatchEvent(new Event('error'));
    await expect(promesa).rejects.toThrow();
  });

  it('rejects after the timeout', async () => {
    await expect(cargarGis(document, 5)).rejects.toThrow();
  });
});

describe('mensajeErrorVincular', () => {
  it('explains a credential Google did not accept (400) without logging out', () => {
    expect(mensajeErrorVincular(400, 'x')).toBe('No se pudo verificar tu cuenta de Google. Inténtalo de nuevo.');
  });

  it('shows why the link was refused (409), with a fallback', () => {
    expect(mensajeErrorVincular(409, 'Esa cuenta de Google ya está vinculada a otro usuario.')).toBe(
      'Esa cuenta de Google ya está vinculada a otro usuario.',
    );
    expect(mensajeErrorVincular(409, null)).toBe('Esa cuenta de Google ya está vinculada a otro usuario.');
  });

  it('explains a disabled feature and a network failure', () => {
    expect(mensajeErrorVincular(404, null)).toBe('Vincular con Google no está disponible.');
    expect(mensajeErrorVincular(0, null)).toBe('No se pudo conectar con el servidor.');
    expect(mensajeErrorVincular(500, null)).toBe('No se pudo vincular tu cuenta de Google.');
  });
});

describe('avisoTrasSesionExpirada', () => {
  it('tells an Invitado whose role changed to sign in again', () => {
    expect(avisoTrasSesionExpirada('Invitado', 'Tu sesión ya no es válida: vuelve a entrar')).toBe(
      'Ya revisaron tu cuenta. Vuelve a iniciar sesión (con Google o tu contraseña) para entrar.',
    );
  });

  it('tells a deactivated Invitado to talk to the encargado', () => {
    expect(avisoTrasSesionExpirada('Invitado', 'Usuario desactivado')).toBe(
      'Tu cuenta fue desactivada. Habla con tu encargado.',
    );
  });

  it('says nothing for any other session', () => {
    expect(avisoTrasSesionExpirada('Tecnico', 'Token inválido o expirado')).toBeNull();
    expect(avisoTrasSesionExpirada(undefined, null)).toBeNull();
  });
});
