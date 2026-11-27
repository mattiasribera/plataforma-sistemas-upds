import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';
import { avisoTrasSesionExpirada, CONFIG_SIN_GOOGLE, ConfigLogin, mensajeErrorGoogle, mensajeErrorVincular, parsearConfigLogin } from './google-login';
import { Perfil, Rol, ROL_DE_ROLE, RolSoporte } from './modelos';
import { alcanza, MapaPermisos, normalizarPermisos } from './permisos';
import { rutaInicio } from './rutas-inicio';
import { urlLogin } from './volver';
import { borrarDatosEnCache } from './cache-datos';
import { RolDemo } from './demo';

/** localStorage key that holds the JWT issued by the backend */
export const TOKEN_KEY = 'upds.token';

/**
 * Second login step for an email (`services/acceso_cuenta.py`): password, Google only, a request
 * still waiting, no access, or no account yet (offer to request one).
 */
export type EstadoCorreo = 'password' | 'google' | 'espera' | 'sin_acceso' | 'nueva';
const ESTADOS_CORREO: readonly EstadoCorreo[] = ['password', 'google', 'espera', 'sin_acceso', 'nueva'];

/** An account request waiting without a session (`/espera` watches it); `recien` = just sent */
export interface SolicitudEnEspera {
  correo: string;
  nombre: string | null;
  recien: boolean;
}
const SOLICITUD_KEY = 'upds.solicitud-espera';
/** localStorage flag: the backend said it runs the portfolio demo (shows the demo banner) */
const DEMO_KEY = 'upds.demo';

function leerModoDemo(): boolean {
  try {
    return localStorage.getItem(DEMO_KEY) === '1';
  } catch {
    return false;
  }
}

/** Response of POST /api/auth/login and POST /api/auth/google */
interface LoginResponse {
  token: string;
  user: { id: number; display_name: string; role: string; email: string };
}

/** Response of GET /api/asignacion/me */
interface MeResponse {
  usuario_id: number;
  perfil_id: string;
  nombre_completo: string;
  correo: string;
  rol: string | null;
  /** Soporte role (Usuarios.Role) */
  role: string;
  /** Usuarios.CanViewDashboard: reports/audit access without the Jefe role */
  can_view_dashboard: boolean;
  /** Effective level per screen module (`core/permisos.ts`) */
  permisos?: Record<string, string>;
  /** Modules granted by a per-user exception (they show in the sidebar despite the role focus) */
  excepciones?: string[];
  activo: boolean;
  turno_habitual: Perfil['turno_habitual'];
  sabado_rotativo: boolean;
  /** Email of the linked Google account (null = not linked) */
  google_email?: string | null;
  es_developer?: boolean;
  permisos_base?: unknown;
  /** Developer only: default levels of every perfiles rol (UI-only "Ver como") */
  permisos_roles?: Record<string, unknown>;
  /** QA mode: the Soporte role the API is answering as (null = none) */
  ver_como?: string | null;
}

/** Where a developer's sidebar switch (full view on/off) is remembered */
const CLAVE_MODO_DEVELOPER = 'upds.modo-developer';

function leerModoDeveloper(): boolean {
  try {
    return localStorage.getItem(CLAVE_MODO_DEVELOPER) === '1';
  } catch {
    return false;
  }
}

/** Developer "Ver como": the chosen role and whether it is the read-only QA mode */
const CLAVE_VER_COMO = 'upds.ver-como';
const CLAVE_VER_COMO_QA = 'upds.ver-como-qa';
/** Header that turns on the API's QA mode (backend app/core/ver_como.py) */
export const HEADER_VER_COMO = 'X-Ver-Como';
/** Backend 403 detail when the session may not use QA mode (no longer a developer) */
export const QA_SOLO_DEVELOPER = 'Solo un developer puede usar el modo QA.';
/** Roles a developer can view the app as */
export const ROLES_VER_COMO: readonly RolSoporte[] = ['Jefe', 'Encargado', 'Tecnico', 'Auxiliar', 'Decano'];

function leerVerComo(): RolSoporte | null {
  try {
    const valor = localStorage.getItem(CLAVE_VER_COMO);
    return ROLES_VER_COMO.includes(valor as RolSoporte) ? (valor as RolSoporte) : null;
  } catch {
    return null;
  }
}

function leerModoQa(): boolean {
  try {
    return localStorage.getItem(CLAVE_VER_COMO_QA) === '1';
  } catch {
    return false;
  }
}

function guardarVerComo(rol: RolSoporte | null, qa: boolean): void {
  try {
    if (rol) localStorage.setItem(CLAVE_VER_COMO, rol);
    else localStorage.removeItem(CLAVE_VER_COMO);
    localStorage.setItem(CLAVE_VER_COMO_QA, rol && qa ? '1' : '0');
  } catch {
    // Private mode: the choice still works for this tab
  }
}

const KNOWN_ROLS: readonly Rol[] = ['admin', 'auxiliar', 'decano', 'encargado', 'invitado', 'tecnico'];
const KNOWN_ROLES: readonly RolSoporte[] = ['Jefe', 'Encargado', 'Auxiliar', 'Tecnico', 'Decano', 'Invitado'];

/** Reads the stored token; storage may be unavailable (private mode) */
function readToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

function writeToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* storage unavailable: the session only lives in memory */
  }
}

/** Extracts the backend error message (`{ detail }`) from an HTTP error */
function backendMessage(error: unknown): string | null {
  if (error instanceof HttpErrorResponse && typeof error.error?.detail === 'string') return error.error.detail;
  return null;
}

/**
 * Manejo de sesión y rol del usuario actual (JWT del backend FastAPI).
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);

  /** JWT de la sesión (null = sin sesión) */
  readonly sesion = signal<string | null>(readToken());
  /** Perfil del usuario (rol, nombre…) */
  readonly perfil = signal<Perfil | null>(null);
  /** true cuando ya se leyó la sesión guardada */
  readonly listo = signal(false);

  /**
   * Soporte role of the session; missing or unknown counts as Invitado (fail closed).
   * In the UI-only "Ver como" view it is the chosen role (the API still sees the real one);
   * in QA mode the perfil itself already comes as the simulated role.
   */
  readonly role = computed<RolSoporte>(() => this.vistaUi() ?? this.perfil()?.role ?? 'Invitado');
  private tieneRol(...roles: RolSoporte[]): boolean {
    return roles.includes(this.role());
  }

  readonly esAdmin = computed(() => this.tieneRol('Jefe'));
  readonly esEncargado = computed(() => this.tieneRol('Encargado'));
  readonly esAuxiliar = computed(() => this.tieneRol('Auxiliar'));
  readonly esTecnico = computed(() => this.tieneRol('Tecnico'));
  readonly esDecano = computed(() => this.tieneRol('Decano'));
  /** Entró pero aún no tiene acceso: solo ve la pantalla de espera */
  readonly esInvitado = computed(() => this.tieneRol('Invitado'));

  /** Developer account: full access while the role (and its label) stays the same */
  readonly esDeveloper = computed(() => this.perfil()?.es_developer === true);
  /** Developer mode: the sidebar shows every screen; off, it shows the plain view of the role */
  readonly modoDeveloper = signal(leerModoDeveloper());

  /** Role a developer chose to view the app as (stored; ignored for anyone else) */
  readonly verComo = signal<RolSoporte | null>(leerVerComo());
  /** Whether that view is the API's read-only QA mode (else UI only) */
  readonly modoQa = signal(leerModoQa());
  /** The chosen role, honoured only on a developer account */
  readonly vistaComo = computed(() => (this.esDeveloper() ? this.verComo() : null));
  /** QA mode: the API answers as the chosen role, read-only */
  readonly qaActivo = computed(() => this.vistaComo() !== null && this.modoQa());
  /** UI-only view: the chosen role, or null; the screens follow its defaults, the API keeps the developer's powers */
  readonly vistaUi = computed(() => (this.modoQa() ? null : this.vistaComo()));
  /**
   * Jefe-only PERMISSION gates (same rule as the API's `actua_como_jefe`): the Jefe role, or an
   * active developer whose real role is not Invitado, outside QA mode (QA follows the simulated
   * role exactly). Role focus, landing and labels keep using `esAdmin`/`role`.
   */
  readonly actuaComoJefe = computed(() => {
    if (this.esAdmin()) return true;
    // A UI-only "Ver como" other than Jefe shows that role's gates
    if (this.vistaUi() !== null) return false;
    const perfil = this.perfil();
    return this.esDeveloper() && !this.qaActivo() && perfil?.activo === true && perfil.role !== 'Invitado';
  });
  /** Value of the X-Ver-Como header for API requests (null = not sent) */
  readonly cabeceraVerComo = computed(() => (this.qaActivo() ? this.vistaComo() : null));

  /**
   * Chooses the "Ver como" role (null = back to the developer) and whether it is QA mode,
   * remembers it, reloads the perfil (QA changes what the API answers) and goes to that
   * role's home page.
   */
  async elegirVistaComo(rol: RolSoporte | null, qa = false): Promise<void> {
    if (rol !== null && !this.esDeveloper()) return;
    this.verComo.set(rol);
    this.modoQa.set(rol !== null && qa);
    guardarVerComo(rol, qa);
    await this.recargarPerfil();
    await this.router.navigateByUrl(rutaInicio(this));
  }

  /** The API refused the QA header (no longer a developer): forget it and reload the real perfil */
  verComoRechazado(): void {
    const habiaPerfil = this.perfil() !== null;
    this.verComo.set(null);
    this.modoQa.set(false);
    guardarVerComo(null, false);
    if (habiaPerfil) void this.recargarPerfil();
  }

  alternarModoDeveloper(): void {
    const activo = !this.modoDeveloper();
    this.modoDeveloper.set(activo);
    try {
      localStorage.setItem(CLAVE_MODO_DEVELOPER, activo ? '1' : '0');
    } catch {
      // Private mode: the switch still works for this tab
    }
  }

  /** Whether the sidebar shows the plain view of the role (a developer with the mode off) */
  private readonly vistaDelRol = computed(() => this.esDeveloper() && !this.modoDeveloper());
  /**
   * Permission map the sidebar is built from; routes and the API keep the full map.
   * UI-only "Ver como": the chosen role's defaults; QA mode: the simulated perfil's own map.
   */
  readonly permisosMenu = computed<MapaPermisos>(() => {
    const perfil = this.perfil();
    const vista = this.vistaUi();
    if (vista) return perfil?.permisos_roles?.[ROL_DE_ROLE[vista]] ?? {};
    if (this.qaActivo()) return perfil?.permisos ?? {};
    return (this.vistaDelRol() ? perfil?.permisos_base : perfil?.permisos) ?? {};
  });
  /** Per-user exceptions the sidebar honours (none in the plain view of the role nor in "Ver como") */
  readonly excepcionesMenu = computed(() =>
    this.vistaDelRol() || this.vistaComo() !== null ? [] : (this.perfil()?.excepciones ?? []),
  );

  /**
   * Permission map the screens' buttons and guards read: the session's own map, or under a
   * UI-only "Ver como" the chosen role's defaults (the API still answers with full powers).
   */
  readonly permisosPantalla = computed<MapaPermisos>(() => {
    const vista = this.vistaUi();
    if (vista) return this.perfil()?.permisos_roles?.[ROL_DE_ROLE[vista]] ?? {};
    return this.perfil()?.permisos ?? {};
  });
  /** Effective permission map of the session (empty = no access) */
  private readonly permisos = this.permisosPantalla;

  /*
   * The historic predicates read the per-screen permission map (same modules as the SQL
   * `fn_puede_*` functions), so a per-user override reaches every screen that still uses them.
   * New code asks `PermisosService` per module.
   */
  /** Edición ACADÉMICA (horarios de clase, cesiones, eventos): horario_academico editar */
  readonly puedeEditar = computed(() => alcanza(this.permisos(), 'horario_academico', 'editar'));
  /** OPERACIÓN (atenciones, estados de PCs, tareas de turno): mi_turno editar */
  readonly puedeOperar = computed(() => alcanza(this.permisos(), 'mi_turno', 'editar'));
  /** Gestión de auxiliares (listado, turnos, rotación, checklist): equipo editar */
  readonly puedeGestionarAuxiliares = computed(() => alcanza(this.permisos(), 'equipo', 'editar'));
  /** Gestión de Soporte (dashboard, reportes, jerarquía, horarios, anuncio): soporte_gestion ver */
  readonly puedeVerDashboard = computed(() => alcanza(this.permisos(), 'soporte_gestion', 'ver'));
  /** Atenciones de Soporte: soporte_atenciones ver */
  readonly puedeVerSoporte = computed(() => alcanza(this.permisos(), 'soporte_atenciones', 'ver'));
  /** Cerrar turno: cierre_turno editar, and someone with a turno (the técnico has none) */
  readonly puedeCerrarTurno = computed(
    () => alcanza(this.permisos(), 'cierre_turno', 'editar') && (this.puedeGestionarAuxiliares() || this.esAuxiliar()),
  );

  /** Portfolio demo backend (`GET /api/auth/config` said `demo: true`); remembered across reloads */
  readonly modoDemo = signal(leerModoDemo());

  private inicializacion: Promise<void> | null = null;
  /** One-shot notice for the login page (e.g. an Invitado that was just enabled) */
  private avisoLogin: string | null = null;

  /** Reads and clears the notice the login page shows once */
  tomarAvisoLogin(): string | null {
    const aviso = this.avisoLogin;
    this.avisoLogin = null;
    return aviso;
  }

  /** Leaves a one-shot notice for the login page */
  dejarAvisoLogin(aviso: string): void {
    this.avisoLogin = aviso;
  }

  /**
   * Remembers an account request that waits without a session (requested from the login form, or
   * an email the login found still waiting) so `/espera` can watch it; sessionStorage, so it
   * survives a reload but not the tab.
   */
  recordarSolicitud(solicitud: SolicitudEnEspera): void {
    try {
      sessionStorage.setItem(SOLICITUD_KEY, JSON.stringify(solicitud));
    } catch {
      /* storage unavailable: /espera then sends back to the login */
    }
  }

  /** The waiting account request of this tab, if any */
  solicitudEnEspera(): SolicitudEnEspera | null {
    try {
      const datos: unknown = JSON.parse(sessionStorage.getItem(SOLICITUD_KEY) ?? 'null');
      if (typeof datos !== 'object' || datos === null) return null;
      const { correo, nombre, recien } = datos as Record<string, unknown>;
      if (typeof correo !== 'string' || !correo) return null;
      return { correo, nombre: typeof nombre === 'string' && nombre ? nombre : null, recien: recien === true };
    } catch {
      return null;
    }
  }

  olvidarSolicitud(): void {
    try {
      sessionStorage.removeItem(SOLICITUD_KEY);
    } catch {
      /* storage unavailable: nothing to forget */
    }
  }

  /** Carga la sesión guardada (se llama desde los guards) */
  inicializar(): Promise<void> {
    if (!this.inicializacion) {
      this.inicializacion = (async () => {
        if (this.sesion()) {
          try {
            await this.cargarPerfil();
            // A stored token of a user that is no longer active is useless: drop it
            if (!this.perfil()?.activo) this.limpiar();
          } catch {
            this.limpiar();
          }
        }
        this.listo.set(true);
      })();
    }
    return this.inicializacion;
  }

  /** Lee el perfil del usuario autenticado desde el backend */
  private async cargarPerfil(): Promise<void> {
    const url = `${environment.apiUrl}/asignacion/me`;
    let me = await firstValueFrom(this.http.get<MeResponse>(url));
    // On start the interceptor cannot know yet that this is a developer: ask again in QA mode
    const qa = me.es_developer === true && this.modoQa() ? this.verComo() : null;
    if (qa && me.ver_como !== qa) {
      try {
        me = await firstValueFrom(this.http.get<MeResponse>(url, { headers: { [HEADER_VER_COMO]: qa } }));
      } catch {
        // Refused (the interceptor already forgot the choice): keep the real perfil
      }
    }
    const rol = KNOWN_ROLS.includes(me.rol as Rol) ? (me.rol as Rol) : 'invitado';
    const role = KNOWN_ROLES.includes(me.role as RolSoporte) ? (me.role as RolSoporte) : 'Invitado';
    this.perfil.set({
      id: me.perfil_id,
      usuario_id: me.usuario_id,
      nombre_completo: me.nombre_completo,
      correo: me.correo,
      rol,
      role,
      can_view_dashboard: me.can_view_dashboard === true,
      permisos: normalizarPermisos(me.permisos),
      excepciones: me.excepciones ?? [],
      activo: me.activo,
      turno_habitual: me.turno_habitual,
      sabado_rotativo: me.sabado_rotativo,
      google_email: me.google_email ?? null,
      es_developer: me.es_developer === true,
      permisos_base: normalizarPermisos(me.permisos_base),
      permisos_roles: Object.fromEntries(
        Object.entries(me.permisos_roles ?? {}).map(([rol, mapa]) => [rol, normalizarPermisos(mapa)]),
      ),
    });
  }

  /** Vuelve a leer el perfil (ej. para ver si el admin ya asignó un rol) */
  async recargarPerfil(): Promise<void> {
    if (!this.sesion()) {
      this.perfil.set(null);
      return;
    }
    try {
      await this.cargarPerfil();
    } catch {
      this.perfil.set(null);
    }
  }

  /** Inicia sesión con correo y contraseña */
  async iniciarSesion(correo: string, password: string): Promise<void> {
    let respuesta: LoginResponse;
    try {
      respuesta = await firstValueFrom(
        this.http.post<LoginResponse>(`${environment.apiUrl}/auth/login`, { email: correo.trim(), password }),
      );
    } catch (e) {
      if (e instanceof HttpErrorResponse && (e.status === 401 || e.status === 403)) {
        throw new Error(e.status === 403 ? 'Su usuario no está activo. Solicite al administrador que lo habilite.' : 'Correo o contraseña incorrectos.');
      }
      throw new Error(backendMessage(e) ?? 'No se pudo conectar con el servidor.');
    }
    await this.abrirSesion(respuesta.token);
  }

  /** Login options (Google button on/off and its public client id); any failure hides Google */
  async configLogin(): Promise<ConfigLogin> {
    try {
      return await this.configLoginEstricta();
    } catch {
      return CONFIG_SIN_GOOGLE;
    }
  }

  /** Login options; rejects when the backend does not answer (the demo build retries) */
  async configLoginEstricta(): Promise<ConfigLogin> {
    const config = parsearConfigLogin(await firstValueFrom(this.http.get<unknown>(`${environment.apiUrl}/auth/config`)));
    this.recordarModoDemo(config.demo === true);
    return config;
  }

  /** Portfolio demo: signs in as the seeded demo account of `rol` (`POST /api/auth/demo`) */
  async iniciarSesionDemo(rol: RolDemo): Promise<void> {
    let respuesta: LoginResponse;
    try {
      respuesta = await firstValueFrom(this.http.post<LoginResponse>(`${environment.apiUrl}/auth/demo`, { rol }));
    } catch (e) {
      throw new Error(
        e instanceof HttpErrorResponse && e.status === 404
          ? 'La demo no está disponible.'
          : (backendMessage(e) ?? 'No se pudo conectar con el servidor.'),
      );
    }
    this.recordarModoDemo(true);
    await this.abrirSesion(respuesta.token);
  }

  private recordarModoDemo(demo: boolean): void {
    this.modoDemo.set(demo);
    try {
      if (demo) localStorage.setItem(DEMO_KEY, '1');
      else localStorage.removeItem(DEMO_KEY);
    } catch {
      /* storage unavailable: the banner then shows until the next reload */
    }
  }

  /** Login email step: which second step this email needs (`POST /api/auth/verificar`) */
  async verificarCorreo(correo: string): Promise<EstadoCorreo> {
    let estado: unknown;
    try {
      ({ estado } = await firstValueFrom(
        this.http.post<{ estado: unknown }>(`${environment.apiUrl}/auth/verificar`, { email: correo.trim() }),
      ));
    } catch (e) {
      throw new Error(backendMessage(e) ?? 'No se pudo conectar con el servidor.');
    }
    if (!ESTADOS_CORREO.includes(estado as EstadoCorreo)) throw new Error('No se pudo revisar tu correo. Inténtalo de nuevo.');
    return estado as EstadoCorreo;
  }

  /** Requests an account: a new Invitado that waits for an Encargado or the Jefe (`POST /api/auth/solicitud`) */
  async solicitarCuenta(datos: { correo: string; nombre: string; motivo: string }): Promise<void> {
    try {
      await firstValueFrom(
        this.http.post(`${environment.apiUrl}/auth/solicitud`, {
          email: datos.correo.trim(),
          nombre: datos.nombre.trim(),
          motivo: datos.motivo.trim() || null,
        }),
      );
    } catch (e) {
      throw new Error(backendMessage(e) ?? 'No se pudo enviar tu solicitud. Revisa la conexión y reintenta.');
    }
  }

  /** Inicia sesión con el ID token que devuelve el botón de Google */
  async iniciarSesionConGoogle(credencial: string): Promise<void> {
    let respuesta: LoginResponse;
    try {
      respuesta = await firstValueFrom(
        this.http.post<LoginResponse>(`${environment.apiUrl}/auth/google`, { credential: credencial }),
      );
    } catch (e) {
      throw new Error(mensajeErrorGoogle(e instanceof HttpErrorResponse ? e.status : 0, backendMessage(e)));
    }
    await this.abrirSesion(respuesta.token);
  }

  /** Links the session's account to the Google account of `credencial` and refreshes the perfil */
  async vincularGoogle(credencial: string): Promise<void> {
    try {
      await firstValueFrom(
        this.http.post<{ google_email: string | null }>(`${environment.apiUrl}/auth/google/vincular`, { credential: credencial }),
      );
    } catch (e) {
      throw new Error(mensajeErrorVincular(e instanceof HttpErrorResponse ? e.status : 0, backendMessage(e)));
    }
    await this.recargarPerfil();
  }

  /** Unlinks the session's own Google account and refreshes the perfil */
  async desvincularGoogle(): Promise<void> {
    try {
      await firstValueFrom(this.http.delete<{ google_email: string | null }>(`${environment.apiUrl}/auth/google/vincular`));
    } catch (e) {
      throw new Error(backendMessage(e) ?? 'No se pudo desvincular tu cuenta de Google.');
    }
    await this.recargarPerfil();
  }

  /** Replaces the session token with the renewed one the backend sent (same user) */
  renovarToken(token: string): void {
    this.sesion.set(token);
    writeToken(token);
  }

  /** Stores the session token and loads the perfil; an unusable session is dropped */
  private async abrirSesion(token: string): Promise<void> {
    this.sesion.set(token);
    writeToken(token);
    try {
      await this.cargarPerfil();
    } catch (e) {
      this.limpiar();
      throw new Error(
        e instanceof HttpErrorResponse && e.status === 403
          ? 'Tu usuario no tiene acceso al sistema de laboratorios.'
          : (backendMessage(e) ?? 'No se pudo cargar tu perfil.'),
      );
    }
    const perfil = this.perfil();
    if (!perfil || !perfil.activo) {
      await this.cerrarSesion();
      throw new Error('Su usuario no está activo. Solicite al administrador que lo habilite.');
    }
  }

  /** Cierra la sesión (el backend no tiene logout: el JWT solo se descarta) */
  async cerrarSesion(): Promise<void> {
    this.limpiar();
  }

  /**
   * Called by the HTTP interceptor when the API answers 401: drop the session and go to login.
   * During a navigation (e.g. a deep link opened with an expired token) only the session is
   * dropped: that navigation's guard redirects to the login with its own `returnUrl`, which a
   * second navigation from here would cancel (and `router.url` is still the previous page).
   */
  sesionExpirada(detalle: string | null = null): void {
    if (!this.sesion() && !this.perfil()) return;
    this.avisoLogin = avisoTrasSesionExpirada(this.perfil()?.role, detalle);
    const enCurso = this.router.currentNavigation() !== null;
    const volver = this.router.url;
    this.limpiar();
    if (enCurso) return;
    // Keep where the user was so signing in again returns there
    void this.router.navigateByUrl(urlLogin(this.router, volver));
  }

  private limpiar(): void {
    writeToken(null);
    void borrarDatosEnCache();
    this.sesion.set(null);
    this.perfil.set(null);
  }
}
