import { describe, expect, it } from 'vitest';
import type { AlcanceUsuarios, UsuarioEquipo } from '../../core/usuarios.service';
import { accionesDe, muestraSinCuenta, opcionesRol, puedeAlternarActivo, rolesNuevos, soloEquipo } from './usuarios-reglas';

const fila = (cambios: Partial<UsuarioEquipo> = {}): UsuarioEquipo => ({
  id: 'p2',
  usuario_id: 2,
  nombre_completo: 'Ana',
  correo: 'ana@upds.local',
  rol: 'auxiliar',
  role: 'Auxiliar',
  activo: true,
  turno_habitual: null,
  sabado_rotativo: false,
  google_email: null,
  especialidad: null,
  sin_cuenta: false,
  editable: false,
  puede_cambiar_password: false,
  puede_desactivar: false,
  roles_permitidos: [],
  ...cambios,
} as UsuarioEquipo);

const alcance = (a: AlcanceUsuarios['alcance'], extra: Partial<AlcanceUsuarios> = {}): AlcanceUsuarios => ({
  alcance: a, roles_creables: [], puede_desvincular_google: false, ...extra,
});

const claves = (u: UsuarioEquipo, a: AlcanceUsuarios) => accionesDe(u, a).map((x) => x.clave);

describe('users page rules (what the API returned, never decided here)', () => {
  it('offers the current role plus the allowed ones in the role select', () => {
    const u = fila({ role: 'Invitado', rol: 'invitado', roles_permitidos: ['auxiliar'] });
    expect(opcionesRol(u).map((r) => r.valor)).toEqual(['Auxiliar', 'Invitado']);
    expect(opcionesRol(fila()).map((r) => r.valor)).toEqual(['Auxiliar']);
  });

  it('toggles activo only when allowed in that direction', () => {
    expect(puedeAlternarActivo(fila({ puede_desactivar: true }))).toBe(true);
    expect(puedeAlternarActivo(fila({ editable: true }))).toBe(false);
    expect(puedeAlternarActivo(fila({ activo: false, editable: true }))).toBe(true);
    expect(puedeAlternarActivo(fila({ activo: false, puede_desactivar: true }))).toBe(false);
    expect(puedeAlternarActivo(fila({ sin_cuenta: true, usuario_id: null, editable: true, puede_desactivar: true }))).toBe(false);
  });

  it('gives the Jefe permissions, especialidad, password and Google unlink', () => {
    const jefe = alcance('admin', { puede_desvincular_google: true, roles_creables: ['admin', 'auxiliar'] });
    expect(claves(fila({ editable: true, puede_cambiar_password: true }), jefe)).toEqual(['permisos', 'especialidad', 'password']);
    // A Jefe's row: editable, but only a Jefe may change their password
    expect(claves(fila({ editable: true, puede_cambiar_password: false }), jefe)).toEqual(['permisos', 'especialidad']);
    expect(claves(fila({ editable: true, puede_cambiar_password: true, google_email: 'a@example.com' }), jefe)).toEqual(['permisos', 'especialidad', 'password', 'google']);
  });

  it('a usuarios ver reader only sees permissions', () => {
    expect(claves(fila(), alcance('lector'))).toEqual(['permisos']);
  });

  it('gives the Encargado password on editable rows and reject on invitados, never permissions', () => {
    const enc = alcance('encargado', { roles_creables: ['auxiliar'] });
    expect(claves(fila({ editable: true, puede_cambiar_password: true, puede_desactivar: true }), enc)).toEqual(['password']);
    expect(claves(fila({ role: 'Invitado', rol: 'invitado', puede_desactivar: true }), enc)).toEqual(['rechazar']);
    expect(claves(fila({ role: 'Invitado', rol: 'invitado', activo: false }), enc)).toEqual([]);
    expect(claves(fila({ google_email: 'a@example.com' }), enc)).toEqual([]);
  });

  it('the Auxiliar and rows without account get no actions', () => {
    expect(claves(fila(), alcance('equipo'))).toEqual([]);
    const jefe = alcance('admin', { puede_desvincular_google: true });
    expect(claves(fila({ sin_cuenta: true, usuario_id: null }), jefe)).toEqual([]);
  });

  it('the read-only team list (Auxiliar) shows only name, role and turno', () => {
    expect(soloEquipo(alcance('equipo'))).toBe(true);
    expect(soloEquipo(null)).toBe(true);
    for (const a of ['admin', 'encargado', 'lector'] as const) expect(soloEquipo(alcance(a))).toBe(false);
  });

  it('lists the roles a new account may get from this actor', () => {
    expect(rolesNuevos(alcance('encargado', { roles_creables: ['auxiliar'] })).map((r) => r.valor)).toEqual(['Auxiliar']);
    expect(rolesNuevos(alcance('admin', { roles_creables: ['admin', 'auxiliar', 'decano', 'encargado', 'tecnico'] })).map((r) => r.valor))
      .toEqual(['Jefe', 'Encargado', 'Auxiliar', 'Tecnico', 'Decano']);
    expect(rolesNuevos(alcance('equipo'))).toEqual([]);
  });

  it('the "sin cuenta" tag shows to whoever manages accounts, never to the team read-only view (auxiliares)', () => {
    const importado = fila({ sin_cuenta: true, usuario_id: null });
    expect(muestraSinCuenta(importado, alcance('equipo'))).toBe(false);
    expect(muestraSinCuenta(importado, null)).toBe(false);
    expect(muestraSinCuenta(importado, alcance('encargado'))).toBe(true);
    expect(muestraSinCuenta(importado, alcance('admin'))).toBe(true);
    expect(muestraSinCuenta(fila({}), alcance('admin'))).toBe(false);
  });
});
