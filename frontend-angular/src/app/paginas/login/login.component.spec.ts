import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthService, EstadoCorreo } from '../../core/auth.service';
import { CARGAR_GIS, ConfigLogin, GoogleAccountsId } from '../../core/google-login';
import { DEMO_BUILD, DemoBuild } from '../../core/demo';
import { LoginComponent } from './login.component';

const HABILITADO: ConfigLogin = { googleClientId: 'abc.apps.googleusercontent.com', googleHabilitado: true };
const DESHABILITADO: ConfigLogin = { googleClientId: 'abc.apps.googleusercontent.com', googleHabilitado: false };

interface Montaje {
  fixture: ComponentFixture<LoginComponent>;
  elemento: HTMLElement;
  auth: {
    iniciarSesionConGoogle: ReturnType<typeof vi.fn>;
    iniciarSesion: ReturnType<typeof vi.fn>;
    verificarCorreo: ReturnType<typeof vi.fn>;
    solicitarCuenta: ReturnType<typeof vi.fn>;
    recordarSolicitud: ReturnType<typeof vi.fn>;
    iniciarSesionDemo: ReturnType<typeof vi.fn>;
    configLoginEstricta: ReturnType<typeof vi.fn>;
  };
  gis: { initialize: ReturnType<typeof vi.fn>; renderButton: ReturnType<typeof vi.fn> };
  router: Router;
}

async function montar(
  config: ConfigLogin,
  gisFalla = false,
  returnUrl: string | null = null,
  aviso: string | null = null,
  estado: EstadoCorreo = 'password',
  demoBuild: DemoBuild = { activo: false, esperaMs: 0, reintentos: 0, pausaMs: 0, cuentaRegresivaS: 60 },
  configEstricta: () => Promise<ConfigLogin> = () => Promise.resolve(config),
): Promise<Montaje> {
  TestBed.resetTestingModule();
  const gis = { initialize: vi.fn(), renderButton: vi.fn() };
  const auth = {
    configLogin: vi.fn(() => Promise.resolve(config)),
    iniciarSesionConGoogle: vi.fn(() => Promise.resolve()),
    iniciarSesion: vi.fn(() => Promise.resolve()),
    verificarCorreo: vi.fn(() => Promise.resolve(estado)),
    solicitarCuenta: vi.fn(() => Promise.resolve()),
    recordarSolicitud: vi.fn(),
    olvidarSolicitud: vi.fn(),
    esInvitado: () => false,
    tomarAvisoLogin: vi.fn(() => aviso),
    iniciarSesionDemo: vi.fn(() => Promise.resolve()),
    configLoginEstricta: vi.fn(configEstricta),
  };
  TestBed.configureTestingModule({
    imports: [LoginComponent],
    providers: [
      provideRouter([]),
      { provide: AuthService, useValue: auth },
      {
        provide: ActivatedRoute,
        useValue: { snapshot: { queryParamMap: convertToParamMap(returnUrl ? { returnUrl } : {}) } },
      },
      {
        provide: CARGAR_GIS,
        useValue: () => (gisFalla ? Promise.reject(new Error('offline')) : Promise.resolve(gis as unknown as GoogleAccountsId)),
      },
      { provide: DEMO_BUILD, useValue: demoBuild },
    ],
  });
  const router = TestBed.inject(Router);
  vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
  const fixture = TestBed.createComponent(LoginComponent);
  await estabilizar(fixture);
  await estabilizar(fixture);
  return { fixture, elemento: fixture.nativeElement as HTMLElement, auth, gis, router };
}

async function estabilizar(fixture: ComponentFixture<LoginComponent>): Promise<void> {
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
}

async function escribir(m: Montaje, selector: string, valor: string): Promise<void> {
  const campo = m.elemento.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector);
  expect(campo, selector).not.toBeNull();
  campo!.value = valor;
  campo!.dispatchEvent(new Event('input'));
  await estabilizar(m.fixture);
}

async function enviar(m: Montaje): Promise<void> {
  m.elemento.querySelector('form')!.dispatchEvent(new Event('submit'));
  await estabilizar(m.fixture);
  await estabilizar(m.fixture);
}

async function pulsar(m: Montaje, texto: string): Promise<void> {
  const boton = [...m.elemento.querySelectorAll('button')].find((b) => b.textContent?.trim() === texto);
  expect(boton, texto).toBeDefined();
  boton!.click();
  await estabilizar(m.fixture);
}

/** Types the email and continues; the mocked backend answers `estado` */
async function hastaElSegundoPaso(m: Montaje, correo = 'ana@upds.edu.bo'): Promise<void> {
  await escribir(m, '#correo', correo);
  await enviar(m);
}

describe('LoginComponent Google button', () => {
  it('is not rendered when the backend disables Google', async () => {
    const { elemento, gis } = await montar(DESHABILITADO);
    expect(elemento.querySelector('[data-google-login]')).toBeNull();
    expect(gis.renderButton).not.toHaveBeenCalled();
    expect(elemento.querySelector('form')).not.toBeNull();
  });

  it('stays hidden when the GIS script fails to load, keeping the email form', async () => {
    const { elemento } = await montar(HABILITADO, true);
    await vi.waitFor(() => expect(elemento.querySelector('[data-google-login]')).toBeNull());
    expect(elemento.querySelector('input#correo')).not.toBeNull();
  });

  it('renders the official "Continue with Google" button in Spanish below the email form', async () => {
    const { elemento, gis } = await montar(HABILITADO);
    expect(elemento.querySelector('[data-google-login]')).not.toBeNull();
    expect(gis.initialize).toHaveBeenCalledWith(expect.objectContaining({ client_id: HABILITADO.googleClientId }));
    expect(gis.renderButton).toHaveBeenCalledWith(
      expect.any(HTMLElement),
      expect.objectContaining({ locale: 'es', text: 'continue_with' }),
    );
  });

  it('renders the button again on a second visit, when the GIS script is already loaded (after a logout)', async () => {
    await montar(HABILITADO);
    const segunda = await montar(HABILITADO);
    await vi.waitFor(() => expect(segunda.gis.renderButton).toHaveBeenCalledTimes(1));
    const bloque = segunda.elemento.querySelector('[data-google-login]');
    expect(bloque?.classList.contains('invisible')).toBe(false);
    expect(segunda.gis.renderButton.mock.calls[0][0]).toBe(bloque?.lastElementChild);
  });

  it('signs in with the credential and honors a safe returnUrl', async () => {
    const { auth, gis, router } = await montar(HABILITADO, false, '/laboratorios/3');
    const opciones = gis.initialize.mock.calls[0][0] as { callback: (r: { credential?: string }) => void };
    opciones.callback({ credential: 'token-google' });
    await vi.waitFor(() => expect(router.navigateByUrl).toHaveBeenCalledWith('/laboratorios/3'));
    expect(auth.iniciarSesionConGoogle).toHaveBeenCalledWith('token-google');
  });

  it('refuses an external returnUrl after a Google sign-in', async () => {
    const { gis, router } = await montar(HABILITADO, false, '//evil.example.com');
    const opciones = gis.initialize.mock.calls[0][0] as { callback: (r: { credential?: string }) => void };
    opciones.callback({ credential: 'token-google' });
    await vi.waitFor(() => expect(router.navigateByUrl).toHaveBeenCalledWith('/'));
  });

  it('shows the backend error in the error area', async () => {
    const { elemento, auth, gis } = await montar(HABILITADO);
    auth.iniciarSesionConGoogle.mockRejectedValueOnce(new Error('No tienes acceso. Pide al Encargado o a la Jefatura que te habilite.'));
    const opciones = gis.initialize.mock.calls[0][0] as { callback: (r: { credential?: string }) => void };
    opciones.callback({ credential: 'token-google' });
    await vi.waitFor(() => expect(elemento.textContent).toContain('No tienes acceso'));
  });

  it('shows the notice left by an expired Invitado session', async () => {
    const { elemento } = await montar(DESHABILITADO, false, null, 'Ya revisaron tu cuenta. Vuelve a iniciar sesión.');
    expect(elemento.querySelector('[data-aviso-login]')?.textContent).toContain('Ya revisaron tu cuenta');
  });
});

describe('LoginComponent email-first flow', () => {
  it('asks for a valid email before calling the backend', async () => {
    const m = await montar(DESHABILITADO);
    await hastaElSegundoPaso(m, 'no-es-un-correo');
    expect(m.auth.verificarCorreo).not.toHaveBeenCalled();
    expect(m.elemento.querySelector('#error-login')?.textContent).toContain('Ingresa un correo válido');
  });

  it('goes to the password step and signs in with that email', async () => {
    const m = await montar(DESHABILITADO, false, null, null, 'password');
    await hastaElSegundoPaso(m, '  ana@upds.edu.bo ');
    expect(m.auth.verificarCorreo).toHaveBeenCalledWith('ana@upds.edu.bo');
    expect(m.elemento.textContent).toContain('Ingresa tu contraseña');
    await escribir(m, '#password', 'secreta-123');
    await enviar(m);
    expect(m.auth.iniciarSesion).toHaveBeenCalledWith('ana@upds.edu.bo', 'secreta-123');
    await vi.waitFor(() => expect(m.router.navigateByUrl).toHaveBeenCalledWith('/'));
  });

  it('toggles the password visibility', async () => {
    const m = await montar(DESHABILITADO, false, null, null, 'password');
    await hastaElSegundoPaso(m);
    expect(m.elemento.querySelector('#password')?.getAttribute('type')).toBe('password');
    await pulsar(m, 'Mostrar');
    expect(m.elemento.querySelector('#password')?.getAttribute('type')).toBe('text');
  });

  it('goes back to the email step from the email chip', async () => {
    const m = await montar(DESHABILITADO, false, null, null, 'password');
    await hastaElSegundoPaso(m);
    (m.elemento.querySelector('button[title="Usar otro correo"]') as HTMLButtonElement).click();
    await estabilizar(m.fixture);
    expect(m.elemento.querySelector('input#correo')).not.toBeNull();
  });

  it('shows the Google button on the "Entra con Google" step', async () => {
    const m = await montar(HABILITADO, false, null, null, 'google');
    await hastaElSegundoPaso(m);
    expect(m.elemento.textContent).toContain('Entra con Google');
    expect(m.elemento.querySelector('[data-google-login]')?.classList.contains('hidden')).toBe(false);
  });

  it('hides the Google button on the password step', async () => {
    const m = await montar(HABILITADO, false, null, null, 'password');
    await hastaElSegundoPaso(m);
    expect(m.elemento.querySelector('[data-google-login]')?.classList.contains('hidden')).toBe(true);
  });

  it('sends a still-waiting email to the shared waiting screen', async () => {
    const m = await montar(DESHABILITADO, false, null, null, 'espera');
    await hastaElSegundoPaso(m);
    expect(m.auth.recordarSolicitud).toHaveBeenCalledWith({ correo: 'ana@upds.edu.bo', nombre: null, recien: false });
    expect(m.router.navigateByUrl).toHaveBeenCalledWith('/espera');
  });

  it('offers to request an account and sends it', async () => {
    const m = await montar(DESHABILITADO, false, null, null, 'nueva');
    await hastaElSegundoPaso(m, 'nuevo@example.com');
    expect(m.elemento.textContent).toContain('No encontramos una cuenta');
    await pulsar(m, 'Solicitar una cuenta');
    expect((m.elemento.querySelector('#correo-solicitud') as HTMLInputElement).value).toBe('nuevo@example.com');

    await escribir(m, '#nombre', ' ab ');
    await enviar(m);
    expect(m.auth.solicitarCuenta).not.toHaveBeenCalled();
    expect(m.elemento.querySelector('#error-login')?.textContent).toContain('Ingresa tu nombre completo');

    await escribir(m, '#nombre', 'Ana Pérez');
    await escribir(m, '#motivo', 'Soy auxiliar nueva');
    await enviar(m);
    expect(m.auth.solicitarCuenta).toHaveBeenCalledWith({ correo: 'nuevo@example.com', nombre: 'Ana Pérez', motivo: 'Soy auxiliar nueva' });
    expect(m.auth.recordarSolicitud).toHaveBeenCalledWith({ correo: 'nuevo@example.com', nombre: 'Ana Pérez', recien: true });
    expect(m.router.navigateByUrl).toHaveBeenCalledWith('/espera');
  });

  it('shows the backend error when the request fails', async () => {
    const m = await montar(DESHABILITADO, false, null, null, 'nueva');
    m.auth.solicitarCuenta.mockRejectedValueOnce(new Error('Hay muchas solicitudes en este momento.'));
    await hastaElSegundoPaso(m, 'nuevo@example.com');
    await pulsar(m, 'Solicitar una cuenta');
    await escribir(m, '#nombre', 'Ana Pérez');
    await enviar(m);
    expect(m.elemento.querySelector('#error-login')?.textContent).toContain('Hay muchas solicitudes');
  });

  it('shows the campus tab and the UPDS slogan', async () => {
    const { elemento } = await montar(DESHABILITADO);
    expect(elemento.querySelector('[data-sede]')?.getAttribute('aria-label')).toBe('UPDS Sistemas, Sede Santa Cruz');
    const eslogan = elemento.querySelector('[data-eslogan]');
    expect(eslogan?.textContent?.replace(/\s+/g, ' ').trim()).toBe('Profesionales + humanos');
    expect(eslogan?.getAttribute('aria-label')).toBe('Profesionales más humanos');
  });
});

describe('LoginComponent demo sign-in', () => {
  const DEMO: ConfigLogin = { ...DESHABILITADO, demo: true };
  const BUILD_DEMO: DemoBuild = { activo: true, esperaMs: 0, reintentos: 3, pausaMs: 0, cuentaRegresivaS: 60 };

  function botonesDemo(elemento: HTMLElement): string[] {
    return [...elemento.querySelectorAll('[data-demo-login] button')].map((b) => b.textContent?.trim() ?? '');
  }

  it('shows no demo buttons when the backend is not in demo mode', async () => {
    const { elemento } = await montar(DESHABILITADO);
    expect(elemento.querySelector('[data-demo-login]')).toBeNull();
    expect(elemento.textContent).not.toContain('Entrar como');
  });

  it('offers one button per demo role when the backend says demo mode is on', async () => {
    const { elemento } = await montar(DEMO);
    expect(botonesDemo(elemento)).toEqual(['Entrar como jefe', 'Entrar como técnico', 'Entrar como encargado', 'Entrar como auxiliar']);
    expect(elemento.querySelector('input#correo')).not.toBeNull();
  });

  it('signs in as the chosen role and goes home', async () => {
    const m = await montar(DEMO);
    await pulsar(m, 'Entrar como técnico');
    expect(m.auth.iniciarSesionDemo).toHaveBeenCalledWith('tecnico');
    await vi.waitFor(() => expect(m.router.navigateByUrl).toHaveBeenCalledWith('/'));
  });

  it('shows the error when the demo sign-in fails', async () => {
    const m = await montar(DEMO);
    m.auth.iniciarSesionDemo.mockRejectedValueOnce(new Error('La demo se está preparando. Inténtalo de nuevo en un minuto.'));
    await pulsar(m, 'Entrar como jefe');
    await vi.waitFor(() => expect(m.elemento.querySelector('#error-login')?.textContent).toContain('La demo se está preparando'));
  });

  it('says the demo is waking up while a demo build waits for a cold backend, then shows the buttons', async () => {
    let responder: (c: ConfigLogin) => void = () => undefined;
    const pendiente = new Promise<ConfigLogin>((r) => (responder = r));
    const m = await montar(DEMO, false, null, null, 'password', BUILD_DEMO, () => pendiente);
    await vi.waitFor(() => expect(m.elemento.querySelector('[data-despertando]')?.textContent).toContain('Despertando la demo'));
    expect(m.elemento.querySelector('[data-demo-login]')).toBeNull();
    responder(DEMO);
    await vi.waitFor(() => expect(m.elemento.querySelector('[data-demo-login]')).not.toBeNull());
    await estabilizar(m.fixture);
    expect(m.elemento.querySelector('[data-despertando]')).toBeNull();
  });

  it('retries the config in a demo build until the backend answers', async () => {
    let intentos = 0;
    const m = await montar(DEMO, false, null, null, 'password', BUILD_DEMO, () =>
      ++intentos < 3 ? Promise.reject(new Error('502')) : Promise.resolve(DEMO),
    );
    await vi.waitFor(() => expect(m.elemento.querySelector('[data-demo-login]')).not.toBeNull());
    expect(intentos).toBe(3);
  });

  it('never shows the waking-up message outside a demo build', async () => {
    const { elemento, auth } = await montar(DESHABILITADO);
    expect(elemento.querySelector('[data-despertando]')).toBeNull();
    expect(elemento.querySelector('[data-cuenta-regresiva]')).toBeNull();
    expect(auth.configLoginEstricta).not.toHaveBeenCalled();
  });
});

describe('LoginComponent demo wake-up countdown', () => {
  const DEMO: ConfigLogin = { ...DESHABILITADO, demo: true };
  const BUILD_DEMO: DemoBuild = { activo: true, esperaMs: 0, reintentos: 40, pausaMs: 3000, cuentaRegresivaS: 60 };

  afterEach(() => vi.useRealTimers());

  /** Advances the fake clock and lets Angular render what changed */
  async function avanzar(m: Montaje, ms: number): Promise<void> {
    await vi.advanceTimersByTimeAsync(ms);
    m.fixture.detectChanges();
  }

  function cuenta(m: Montaje): string {
    return m.elemento.querySelector('[data-cuenta-regresiva]')?.textContent?.trim() ?? '';
  }

  it('counts the estimated wake-up down from 60 s every second, then says it is almost ready', async () => {
    vi.useFakeTimers();
    const m = await montar(DEMO, false, null, null, 'password', BUILD_DEMO, () => new Promise<ConfigLogin>(() => undefined));
    await avanzar(m, 0);
    expect(m.elemento.querySelector('[data-despertando]')?.textContent).toContain('Despertando la demo');
    expect(cuenta(m)).toContain('60 s');
    await avanzar(m, 1000);
    expect(cuenta(m)).toContain('59 s');
    await avanzar(m, 9000);
    expect(cuenta(m)).toContain('50 s');
    await avanzar(m, 50_000);
    expect(cuenta(m)).toContain('Ya casi está…');
    await avanzar(m, 5000);
    expect(cuenta(m)).toContain('Ya casi está…');
  });

  it('keeps polling every 3 s and enables the demo sign-in as soon as the backend answers', async () => {
    vi.useFakeTimers();
    let intentos = 0;
    const m = await montar(DEMO, false, null, null, 'password', BUILD_DEMO, () =>
      ++intentos < 10 ? Promise.reject(new Error('502')) : Promise.resolve(DEMO),
    );
    await avanzar(m, 0);
    expect(m.elemento.querySelector('[data-demo-login]')).toBeNull();
    await avanzar(m, 3000);
    expect(intentos).toBe(2);
    await avanzar(m, 7 * 3000);
    expect(intentos).toBe(9);
    expect(m.elemento.querySelector('[data-despertando]')).not.toBeNull();
    await avanzar(m, 3000);
    expect(intentos).toBe(10);
    expect(m.elemento.querySelector('[data-demo-login]')).not.toBeNull();
    expect(m.elemento.querySelector('[data-despertando]')).toBeNull();
    const boton = m.elemento.querySelector<HTMLButtonElement>('[data-demo-login] button');
    expect(boton?.disabled).toBe(false);
  });

  it('stops its countdown when the login is destroyed', async () => {
    vi.useFakeTimers();
    const m = await montar(DEMO, false, null, null, 'password', BUILD_DEMO, () => new Promise<ConfigLogin>(() => undefined));
    await avanzar(m, 1000);
    const antes = vi.getTimerCount();
    m.fixture.destroy();
    expect(vi.getTimerCount()).toBeLessThan(antes);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(vi.getTimerCount()).toBe(0);
  });
});
