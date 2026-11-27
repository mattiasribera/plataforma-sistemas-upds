import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sesionPrueba } from '../testing/sesion-prueba';
import type { AuthService } from './auth.service';
import { exigirAdmin } from './guards';
import type { Perfil, RolSoporte } from './modelos';
import { PermisosService } from './permisos.service';
import { RUTA_CENTRO, RUTA_INICIO_SOPORTE, rutaInicio } from './rutas-inicio';

/** A session of `role`; `developer` adds the flag the API sends in /me (also in QA mode) */
function sesion(role: RolSoporte, developer = false): AuthService {
  const auth = sesionPrueba(role, {});
  auth.perfil.update((p) => ({ ...p, es_developer: developer }) as Perfil);
  return auth;
}

/** QA mode: the perfil already comes as the simulated role, with the developer flag */
function enQa(auth: AuthService, rol: RolSoporte): AuthService {
  auth.verComo.set(rol);
  auth.modoQa.set(true);
  return auth;
}

async function centro(): Promise<boolean | string> {
  const resultado = await TestBed.runInInjectionContext(() =>
    exigirAdmin({} as ActivatedRouteSnapshot, { url: RUTA_CENTRO } as RouterStateSnapshot),
  );
  return resultado instanceof UrlTree ? TestBed.inject(Router).serializeUrl(resultado) : (resultado as boolean);
}

beforeEach(() => localStorage.clear());
afterEach(() => localStorage.clear());

describe('AuthService.actuaComoJefe (Jefe-only permission gates)', () => {
  it('is the Jefe role, or a developer with a real role', () => {
    expect(sesion('Jefe').actuaComoJefe()).toBe(true);
    expect(sesion('Tecnico', true).actuaComoJefe()).toBe(true);
    expect(sesion('Tecnico').actuaComoJefe()).toBe(false);
    expect(sesion('Encargado').actuaComoJefe()).toBe(false);
    expect(sesion('Invitado', true).actuaComoJefe()).toBe(false);
  });

  it('follows the simulated role in QA mode, with no developer bypass', () => {
    expect(enQa(sesion('Tecnico', true), 'Tecnico').actuaComoJefe()).toBe(false);
    expect(enQa(sesion('Decano', true), 'Decano').actuaComoJefe()).toBe(false);
    expect(enQa(sesion('Jefe', true), 'Jefe').actuaComoJefe()).toBe(true);
  });

  it('keeps the developer role focus on the Técnico one', () => {
    const auth = sesion('Tecnico', true);
    expect(auth.esAdmin()).toBe(false);
    expect(auth.esTecnico()).toBe(true);
    expect(rutaInicio(auth)).toBe(RUTA_INICIO_SOPORTE);
  });
});

describe('exigirAdmin', () => {
  it('lets the Jefe and a developer in, sends a plain Técnico home', async () => {
    sesion('Jefe');
    expect(await centro()).toBe(true);
    sesion('Tecnico', true);
    expect(await centro()).toBe(true);
    sesion('Tecnico');
    expect(await centro()).toBe('/');
  });

  it('refuses a developer in QA mode as Técnico, and an Invitado with the flag', async () => {
    enQa(sesion('Tecnico', true), 'Tecnico');
    expect(await centro()).toBe('/');
    sesion('Invitado', true);
    expect(await centro()).toBe('/');
  });
});

describe('PermisosService.reporteSemanal', () => {
  function reporte(auth: AuthService): boolean {
    void auth;
    return TestBed.inject(PermisosService).reporteSemanal();
  }

  it('opens to the Jefe and a developer, not to a plain Técnico nor in QA mode', () => {
    expect(reporte(sesion('Jefe'))).toBe(true);
    expect(reporte(sesion('Tecnico', true))).toBe(true);
    expect(reporte(sesion('Tecnico'))).toBe(false);
    expect(reporte(enQa(sesion('Tecnico', true), 'Tecnico'))).toBe(false);
  });
});
