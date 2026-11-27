import { inject, Injectable } from '@angular/core';
import { ApiRaizService, ApiService } from './api.service';
import { Rol, ROL_DE_ROLE, RolSoporte, UsuarioSistema } from './modelos';
import { ModuloPermiso, NivelPermiso } from './permisos';

/**
 * A row of the users page: the perfil with its Soporte user, plus what the session may do
 * with it. The flags come from the API (`services/politica_usuarios.py`), which checks
 * every write again; the page only uses them to offer the allowed controls.
 */
export interface UsuarioEquipo extends Omit<UsuarioSistema, 'usuario_id' | 'correo'> {
  /** Null for an imported perfil without account (`sin_cuenta`) */
  usuario_id: number | null;
  /** Null (like google_email and especialidad) in an Auxiliar's read-only team list */
  correo: string | null;
  /** Imported auxiliar/encargado with no account yet: gets one on the first Google sign-in (read-only) */
  sin_cuenta: boolean;
  /** Name, password, activo and turno may be changed */
  editable: boolean;
  /** May be deactivated (an invitado: rejected) */
  puede_desactivar: boolean;
  /** The session may reset its password (a Jefe's only by another Jefe) */
  puede_cambiar_password: boolean;
  /** Perfiles rols it may be moved to (current one excluded) */
  roles_permitidos: Rol[];
}

/** Scope of the session on the users page (`GET /usuarios/alcance`) */
export interface AlcanceUsuarios {
  /** admin: everything · encargado: team accounts · lector: all, read-only · equipo: team list, read-only */
  alcance: 'admin' | 'encargado' | 'lector' | 'equipo';
  /** Rols a new account may get (empty: no "Nuevo usuario") */
  roles_creables: Rol[];
  puede_desvincular_google: boolean;
}

/** Datos de un usuario nuevo */
export interface NuevoUsuario {
  nombre_completo: string;
  correo: string;
  password: string;
  /** A new account always gets access, so never Invitado */
  role: Exclude<RolSoporte, 'Invitado'>;
}

/** Campos editables de un usuario (solo se mandan los que cambian) */
export type CambiosUsuario = Partial<Pick<UsuarioSistema, 'nombre_completo' | 'role' | 'activo' | 'turno_habitual' | 'sabado_rotativo'>>;

/** A permission module with its cap (`GET /permisos/modulos`) */
export interface ModuloMatriz {
  codigo: ModuloPermiso;
  etiqueta: string;
  nivel_maximo: NivelPermiso;
}

/** Modules plus the default level of every rol */
export interface MatrizPermisos {
  modulos: ModuloMatriz[];
  roles: Record<string, Partial<Record<ModuloPermiso, NivelPermiso>>>;
}

/** A per-user override */
export interface ExcepcionPermiso {
  nivel: NivelPermiso;
  updated_by: number | null;
  updated_at: string;
}

/** `GET /permisos/usuarios/{id}`: role default, overrides and effective level per module */
export interface PermisosUsuario {
  usuario_id: number;
  role: string;
  rol: string | null;
  defecto: Partial<Record<ModuloPermiso, NivelPermiso>>;
  excepciones: Partial<Record<ModuloPermiso, ExcepcionPermiso>>;
  efectivo: Partial<Record<ModuloPermiso, NivelPermiso>>;
  /** Developer account: `efectivo` is full whatever the board says */
  es_developer?: boolean;
}

/** Overrides to save: a level, or null to go back to the role default */
export type CambiosPermisos = Partial<Record<ModuloPermiso, NivelPermiso | null>>;

/**
 * User management, scoped per role by the API (Jefe: all; Encargado: the team accounts;
 * Auxiliar: the team list read-only). Users are the Soporte ones and the screen speaks
 * Soporte roles; the API takes the perfiles `rol`, so the role is translated
 * here with ROL_DE_ROLE (the server maps it back with ROL_TO_ROLE). Only the
 * horarios-only data (habitual shift, Saturday rotation) lives in perfiles.
 */
@Injectable({ providedIn: 'root' })
export class UsuariosService {
  private readonly api = inject(ApiService);
  private readonly apiRaiz = inject(ApiRaizService);

  listar(): Promise<UsuarioEquipo[]> {
    return this.api.get<UsuarioEquipo[]>('/usuarios');
  }

  /** What the session may do on the page (403 for roles without it) */
  alcance(): Promise<AlcanceUsuarios> {
    return this.api.get<AlcanceUsuarios>('/usuarios/alcance');
  }

  crear({ role, ...datos }: NuevoUsuario): Promise<UsuarioEquipo> {
    return this.api.post<UsuarioEquipo>('/usuarios', { ...datos, rol: ROL_DE_ROLE[role] });
  }

  actualizar(id: string, { role, ...cambios }: CambiosUsuario): Promise<UsuarioEquipo> {
    return this.api.patch<UsuarioEquipo>(`/usuarios/${id}`, role ? { ...cambios, rol: ROL_DE_ROLE[role] } : cambios);
  }

  /**
   * Sets (or clears with null) a user's especialidad by Soporte id (`usuario_id`).
   * `/asignacion/usuarios` does not take it, so it goes to `/api/usuarios` (usuarios editar).
   */
  guardarEspecialidad(usuarioId: number, especialidad: string | null): Promise<void> {
    return this.apiRaiz.patch<void>(`/usuarios/${usuarioId}/especialidad`, { especialidad });
  }

  /** Unlinks the user's Google account (Jefe; audited, sessions stay valid) */
  desvincularGoogle(id: string): Promise<void> {
    return this.api.delete(`/usuarios/${id}/google`);
  }

  cambiarPassword(id: string, password: string): Promise<void> {
    return this.api.post<void>(`/usuarios/${id}/password`, { password });
  }

  /** Modules and role defaults of the permission matrix (usuarios ver) */
  matrizPermisos(): Promise<MatrizPermisos> {
    return this.api.get<MatrizPermisos>('/permisos/modulos');
  }

  /** Permissions of one user by Soporte id (`usuario_id`) */
  permisos(usuarioId: number): Promise<PermisosUsuario> {
    return this.api.get<PermisosUsuario>(`/permisos/usuarios/${usuarioId}`);
  }

  /** Saves only the changed modules (usuarios editar); the server audits each change */
  guardarPermisos(usuarioId: number, permisos: CambiosPermisos): Promise<PermisosUsuario> {
    return this.api.put<PermisosUsuario>(`/permisos/usuarios/${usuarioId}`, { permisos });
  }
}
