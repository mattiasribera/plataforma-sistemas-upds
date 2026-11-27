/**
 * Sign in with Google (Google Identity Services, GIS): the pure parts of the login button.
 * The GIS script is cross-origin and loaded lazily by the login page only; it is not part of the
 * bundle nor cached by the service worker (ngsw only caches the origins it lists).
 */
import { InjectionToken } from '@angular/core';

export const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const ID_SCRIPT = 'gis-cliente';
export const ESPERA_GIS_MS = 8000;

/** Login options published by `GET /api/auth/config` */
export interface ConfigLogin {
  googleClientId: string;
  googleHabilitado: boolean;
  /** Portfolio demo backend (`DEMO_MODE`): the login offers the one-click demo sign-in */
  demo?: true;
}

export const CONFIG_SIN_GOOGLE: ConfigLogin = { googleClientId: '', googleHabilitado: false };

/** Minimal surface of `google.accounts.id` used by the login page */
export interface GoogleAccountsId {
  initialize(opciones: {
    client_id: string;
    callback: (respuesta: { credential?: string }) => void;
    auto_select?: boolean;
    cancel_on_tap_outside?: boolean;
    context?: 'signin' | 'signup' | 'use';
  }): void;
  renderButton(
    contenedor: HTMLElement,
    opciones: {
      type?: 'standard' | 'icon';
      theme?: TemaBotonGoogle;
      size?: 'large' | 'medium' | 'small';
      text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
      shape?: 'rectangular' | 'pill';
      logo_alignment?: 'left' | 'center';
      width?: number;
      locale?: string;
    },
  ): void;
}

export type TemaBotonGoogle = 'outline' | 'filled_blue' | 'filled_black';

/** Fails closed: anything unexpected hides the Google button */
export function parsearConfigLogin(raw: unknown): ConfigLogin {
  if (typeof raw !== 'object' || raw === null) return CONFIG_SIN_GOOGLE;
  const { google_client_id: id, google_enabled: habilitado, demo } = raw as Record<string, unknown>;
  const extra: Pick<ConfigLogin, 'demo'> = demo === true ? { demo: true } : {};
  if (typeof id !== 'string' || !id.trim() || habilitado !== true) {
    return { googleClientId: typeof id === 'string' ? id.trim() : '', googleHabilitado: false, ...extra };
  }
  return { googleClientId: id.trim(), googleHabilitado: true, ...extra };
}

/** Spanish message for a failed `POST /api/auth/google` (`detail` = backend message) */
export function mensajeErrorGoogle(status: number, detail: string | null): string {
  switch (status) {
    case 401:
      return 'No se pudo verificar tu cuenta de Google. Inténtalo de nuevo.';
    case 403:
      return detail ?? 'No tienes acceso. Pide al Encargado o a la Jefatura que te habilite.';
    case 404:
      return 'El inicio de sesión con Google no está disponible.';
    case 0:
      return 'No se pudo conectar con el servidor.';
    default:
      return detail ?? 'No se pudo iniciar sesión con Google.';
  }
}

/** Spanish message for a failed `POST /api/auth/google/vincular` (never 401: the session stays) */
export function mensajeErrorVincular(status: number, detail: string | null): string {
  switch (status) {
    case 400:
      return 'No se pudo verificar tu cuenta de Google. Inténtalo de nuevo.';
    case 409:
      return detail ?? 'Esa cuenta de Google ya está vinculada a otro usuario.';
    case 404:
      return 'Vincular con Google no está disponible.';
    case 0:
      return 'No se pudo conectar con el servidor.';
    default:
      return detail ?? 'No se pudo vincular tu cuenta de Google.';
  }
}

/** Backend 401 reason of a deactivated account (`core/security.py`) */
const DETALLE_DESACTIVADO = 'Usuario desactivado';

/**
 * Notice for the login page when an Invitado's session ends with a 401. Enabling the account
 * changes its role, which revokes its tokens: the waiting screen cannot just reload, the person
 * signs in again. Other sessions get no notice (the login shows its own errors).
 */
export function avisoTrasSesionExpirada(roleAnterior: string | undefined, detalle: string | null): string | null {
  if (roleAnterior !== 'Invitado') return null;
  if (detalle === DETALLE_DESACTIVADO) return 'Tu cuenta fue desactivada. Habla con tu encargado.';
  return 'Ya revisaron tu cuenta. Vuelve a iniciar sesión (con Google o tu contraseña) para entrar.';
}

export function temaBotonGoogle(oscuro: boolean): TemaBotonGoogle {
  return oscuro ? 'filled_black' : 'outline';
}

function gisCargado(): GoogleAccountsId | null {
  const google = (window as { google?: { accounts?: { id?: GoogleAccountsId } } }).google;
  return google?.accounts?.id ?? null;
}

/**
 * Loads the GIS script once and resolves with `google.accounts.id`. Rejects when it cannot load
 * (offline, blocked) or takes longer than `esperaMs`; a failed script tag is removed so a later
 * visit can try again.
 */
export function cargarGis(doc: Document = document, esperaMs = ESPERA_GIS_MS): Promise<GoogleAccountsId> {
  const listo = gisCargado();
  if (listo) return Promise.resolve(listo);
  return new Promise<GoogleAccountsId>((resolve, reject) => {
    let script = doc.getElementById(ID_SCRIPT) as HTMLScriptElement | null;
    if (!script) {
      script = doc.createElement('script');
      script.id = ID_SCRIPT;
      script.src = GIS_SCRIPT_URL;
      script.async = true;
      script.defer = true;
      doc.head.appendChild(script);
    }
    const elemento = script;
    const terminar = (error: string | null): void => {
      clearTimeout(reloj);
      elemento.removeEventListener('load', alCargar);
      elemento.removeEventListener('error', alFallar);
      const id = error ? null : gisCargado();
      if (id) {
        resolve(id);
        return;
      }
      elemento.remove();
      reject(new Error(error ?? 'Google Identity Services no está disponible'));
    };
    const alCargar = (): void => terminar(null);
    const alFallar = (): void => terminar('No se pudo cargar Google Identity Services');
    const reloj = setTimeout(() => terminar('Google Identity Services tardó demasiado'), esperaMs);
    elemento.addEventListener('load', alCargar);
    elemento.addEventListener('error', alFallar);
  });
}

/** Loader of the GIS script; tests replace it so they never touch the network */
export const CARGAR_GIS = new InjectionToken<() => Promise<GoogleAccountsId>>('CARGAR_GIS', {
  providedIn: 'root',
  factory: () => () => cargarGis(),
});
