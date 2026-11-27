import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, CanActivateFn, Router, RouterStateSnapshot, UrlTree } from '@angular/router';
import { describe, expect, it } from 'vitest';
import type { RolSoporte } from './modelos';
import type { MapaPermisos } from './permisos';
import { exigirModulo, exigirUsuarios, negarARoles } from './guards';
import { RUTA_MI_TURNO } from './rutas-inicio';
import { sesionPrueba } from '../testing/sesion-prueba';

/** Runs `guard` for `url` with a session of `role` and `permisos`; UrlTrees come back as text */
async function navegar(
  guard: CanActivateFn,
  url: string,
  role: RolSoporte,
  permisos: MapaPermisos,
  excepciones: string[] = [],
): Promise<boolean | string> {
  sesionPrueba(role, permisos, excepciones);
  const resultado = await TestBed.runInInjectionContext(() =>
    guard({} as ActivatedRouteSnapshot, { url } as RouterStateSnapshot),
  );
  return resultado instanceof UrlTree ? TestBed.inject(Router).serializeUrl(resultado) : (resultado as boolean);
}

describe('exigirModulo', () => {
  it('allows a session at or above the level', async () => {
    expect(await navegar(exigirModulo('objetos_perdidos'), '/objetos-perdidos', 'Encargado', { objetos_perdidos: 'ver' })).toBe(true);
    expect(await navegar(exigirModulo('objetos_perdidos', 'ver'), '/objetos-perdidos', 'Encargado', { objetos_perdidos: 'editar' })).toBe(true);
  });

  it('redirects to the role home when the level is not reached', async () => {
    expect(await navegar(exigirModulo('objetos_perdidos', 'editar'), '/objetos-perdidos', 'Encargado', { objetos_perdidos: 'ver' })).toBe(RUTA_MI_TURNO);
    expect(await navegar(exigirModulo('guias'), '/guias', 'Decano', {})).toBe('/');
  });

  it('accepts any of the alternative [modulo, nivel] pairs', async () => {
    const guard = exigirModulo('catalogos', 'ver', ['equipo', 'editar']);
    expect(await navegar(guard, '/configuracion', 'Auxiliar', { equipo: 'editar' })).toBe(true);
    expect(await navegar(guard, '/configuracion', 'Auxiliar', { equipo: 'ver' })).toBe(RUTA_MI_TURNO);
  });

  it('sends the session to its profile when the denied page is its own home (no loop)', async () => {
    expect(await navegar(exigirModulo('mi_turno'), RUTA_MI_TURNO, 'Auxiliar', {})).toBe('/cuenta/perfil');
    expect(await navegar(exigirModulo('mi_turno'), `${RUTA_MI_TURNO}?lab=3#x`, 'Auxiliar', {})).toBe('/cuenta/perfil');
  });
});

describe('negarARoles', () => {
  it('sends a denied role to its home', async () => {
    expect(await navegar(negarARoles(['Decano']), '/cuenta/notas', 'Decano', {})).toBe('/');
    expect(await navegar(negarARoles(['Decano'], ['laboratorios']), '/mantenimiento', 'Decano', { laboratorios: 'ver' })).toBe('/');
  });

  it('lets other roles through', async () => {
    expect(await navegar(negarARoles(['Decano']), '/cuenta/notas', 'Encargado', {})).toBe(true);
    expect(await navegar(negarARoles(['Decano'], ['laboratorios']), '/mantenimiento', 'Jefe', {})).toBe(true);
  });

  it('a per-user exception in one of its modules lets the denied role in (like the sidebar)', async () => {
    const guard = negarARoles(['Decano'], ['laboratorios', 'inventario']);
    expect(await navegar(guard, '/mantenimiento', 'Decano', { inventario: 'ver' }, ['inventario'])).toBe(true);
    expect(await navegar(guard, '/mantenimiento', 'Decano', { laboratorios: 'ver' }, ['guias'])).toBe('/');
    // Without modules there is nothing an exception can grant
    expect(await navegar(negarARoles(['Decano']), '/cuenta/notas', 'Decano', {}, ['guias'])).toBe('/');
  });

  it('sends the session to its profile when the denied page is its own home (no loop)', async () => {
    expect(await navegar(negarARoles(['Decano']), '/?x=1', 'Decano', {})).toBe('/cuenta/perfil');
  });
});

describe('exigirUsuarios', () => {
  it('opens /usuarios to the Jefe, the Encargado and the Auxiliar (same scopes as the API)', async () => {
    expect(await navegar(exigirUsuarios, '/usuarios', 'Jefe', { usuarios: 'editar' })).toBe(true);
    expect(await navegar(exigirUsuarios, '/usuarios', 'Encargado', { equipo: 'editar' })).toBe(true);
    expect(await navegar(exigirUsuarios, '/usuarios', 'Encargado', {})).toBe(true);
    expect(await navegar(exigirUsuarios, '/usuarios', 'Auxiliar', {})).toBe(true);
  });

  it('keeps Técnico and Decano out unless an override grants usuarios or equipo editar', async () => {
    expect(await navegar(exigirUsuarios, '/usuarios', 'Decano', {})).toBe('/');
    expect(await navegar(exigirUsuarios, '/usuarios', 'Tecnico', {})).not.toBe(true);
    expect(await navegar(exigirUsuarios, '/usuarios', 'Tecnico', { usuarios: 'ver' })).toBe(true);
    expect(await navegar(exigirUsuarios, '/usuarios', 'Decano', { equipo: 'editar' })).toBe(true);
    expect(await navegar(exigirUsuarios, '/usuarios', 'Decano', { equipo: 'ver' })).toBe('/');
  });
});
