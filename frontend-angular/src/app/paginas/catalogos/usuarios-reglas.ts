import type { AccionFila } from '../../compartido/acciones-fila';
import { ROL_DE_ROLE, ROLES_SOPORTE, RolSoporte } from '../../core/modelos';
import type { AlcanceUsuarios, UsuarioEquipo } from '../../core/usuarios.service';

/**
 * What the users page offers on each row, read from the flags the API returned for the
 * session (the API decides and checks every write again; nothing is decided here).
 */

type OpcionRol = (typeof ROLES_SOPORTE)[number];

/** Role select options: the current role plus the ones the session may move it to */
export function opcionesRol(u: UsuarioEquipo): OpcionRol[] {
  return ROLES_SOPORTE.filter((r) => r.valor === u.role || u.roles_permitidos.includes(ROL_DE_ROLE[r.valor]));
}

/** The Estado chip toggles only in an allowed direction (deactivate vs. activate) */
export function puedeAlternarActivo(u: UsuarioEquipo): boolean {
  return !u.sin_cuenta && (u.activo ? u.puede_desactivar : u.editable);
}

/** Row menu: permissions (usuarios ver), especialidad (Jefe), password, reject an invitado, Google unlink */
export function accionesDe(u: UsuarioEquipo, alcance: AlcanceUsuarios): AccionFila[] {
  if (u.sin_cuenta) return [];
  const acciones: AccionFila[] = [];
  if (alcance.alcance === 'admin' || alcance.alcance === 'lector') acciones.push({ clave: 'permisos', texto: 'Permisos', icono: 'candado' });
  if (alcance.alcance === 'admin') acciones.push({ clave: 'especialidad', texto: 'Especialidad', icono: 'editar' });
  if (u.puede_cambiar_password) acciones.push({ clave: 'password', texto: 'Cambiar contraseña', icono: 'clave' });
  if (u.role === 'Invitado' && u.activo && u.puede_desactivar) acciones.push({ clave: 'rechazar', texto: 'Rechazar', icono: 'eliminar', peligro: true });
  if (alcance.puede_desvincular_google && u.google_email) acciones.push({ clave: 'google', texto: 'Desvincular Google', icono: 'eliminar' });
  return acciones;
}

/** Roles a new account may get from the session (empty: no "Nuevo usuario") */
export function rolesNuevos(alcance: AlcanceUsuarios): { valor: Exclude<RolSoporte, 'Invitado'>; texto: string }[] {
  return ROLES_SOPORTE.filter(
    (r): r is { valor: Exclude<RolSoporte, 'Invitado'>; texto: string } => r.valor !== 'Invitado' && alcance.roles_creables.includes(ROL_DE_ROLE[r.valor]),
  );
}

/**
 * Read-only team list of an Auxiliar: name, role and turno only (the API sends no correo,
 * Google email or especialidad). Also while the scope is still unknown.
 */
/** The "sin cuenta (entra con Google)" tag: for whoever manages accounts, not the team's read-only view */
export function muestraSinCuenta(u: UsuarioEquipo, alcance: AlcanceUsuarios | null): boolean {
  return u.sin_cuenta && !soloEquipo(alcance);
}

export function soloEquipo(alcance: AlcanceUsuarios | null): boolean {
  return !alcance || alcance.alcance === 'equipo';
}
