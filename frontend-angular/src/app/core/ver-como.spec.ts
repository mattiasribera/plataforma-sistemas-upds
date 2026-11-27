import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { environment } from '../../environments/environment';
import { menuVisible } from '../paginas/layout/menu';
import { authInterceptor } from './auth.interceptor';
import { AuthService, HEADER_VER_COMO, QA_SOLO_DEVELOPER, TOKEN_KEY } from './auth.service';
import { PermisosService } from './permisos.service';
import type { Perfil, RolSoporte } from './modelos';
import type { MapaPermisos } from './permisos';

const ME = `${environment.apiUrl}/asignacion/me`;
const DECANO: MapaPermisos = { horario_academico: 'editar', laboratorios: 'ver', soporte_atenciones: 'editar' };
const TODO: MapaPermisos = { horario_academico: 'editar', laboratorios: 'editar', usuarios: 'editar', auditoria: 'ver', soporte_gestion: 'editar' };

function preparar(developer: boolean, role: RolSoporte = 'Tecnico') {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting(), provideRouter([])],
  });
  const auth = TestBed.inject(AuthService);
  auth.sesion.set('token');
  auth.perfil.set({
    id: 'p1', nombre_completo: 'Prueba', correo: 'p@upds.local', activo: true, role, rol: 'tecnico',
    permisos: TODO, excepciones: ['usuarios'], es_developer: developer, permisos_base: {},
    permisos_roles: developer ? { decano: DECANO } : {},
  } as Perfil);
  return { auth, http: TestBed.inject(HttpClient), ctrl: TestBed.inject(HttpTestingController) };
}

beforeEach(() => localStorage.clear());
afterEach(() => localStorage.clear());

describe('UI-only "Ver como"', () => {
  it('builds the sidebar from the chosen role defaults with no exceptions', () => {
    const { auth } = preparar(true);
    auth.verComo.set('Decano');
    expect(auth.role()).toBe('Decano');
    expect(auth.permisosMenu()).toEqual(DECANO);
    expect(auth.excepcionesMenu()).toEqual([]);
    const rutas = menuVisible(auth).flatMap((g) => g.items.map((i) => i.ruta));
    expect(rutas).not.toContain('/usuarios');
    expect(rutas).not.toContain('/auditoria');
  });

  it('page buttons follow the chosen role (no announcement for the Decano), not the developer powers', () => {
    const { auth } = preparar(true);
    const permisos = TestBed.inject(PermisosService);
    expect(permisos.puedeEditar('soporte_gestion')).toBe(true);
    expect(auth.actuaComoJefe()).toBe(true);
    auth.verComo.set('Decano');
    expect(permisos.mapa()).toEqual(DECANO);
    expect(permisos.puedeEditar('soporte_gestion')).toBe(false);
    expect(auth.puedeVerDashboard()).toBe(false);
    expect(auth.actuaComoJefe()).toBe(false);
    auth.verComo.set('Jefe');
    expect(auth.actuaComoJefe()).toBe(true);
    auth.verComo.set(null);
    expect(permisos.mapa()).toEqual(TODO);
    expect(auth.puedeVerDashboard()).toBe(true);
  });

  it('sends no X-Ver-Como header', async () => {
    const { auth, http, ctrl } = preparar(true);
    auth.verComo.set('Decano');
    const peticion = firstValueFrom(http.get(`${environment.apiUrl}/algo`));
    const req = ctrl.expectOne(`${environment.apiUrl}/algo`);
    expect(req.request.headers.has(HEADER_VER_COMO)).toBe(false);
    req.flush({});
    await peticion;
  });

  it('is ignored for an account that is not a developer', () => {
    const { auth } = preparar(false);
    auth.verComo.set('Jefe');
    auth.modoQa.set(true);
    expect(auth.vistaComo()).toBeNull();
    expect(auth.role()).toBe('Tecnico');
    expect(auth.cabeceraVerComo()).toBeNull();
    expect(auth.permisosMenu()).toEqual(TODO);
  });
});

describe('QA mode', () => {
  it('adds X-Ver-Como to API requests, never to other URLs', async () => {
    const { auth, http, ctrl } = preparar(true);
    auth.verComo.set('Auxiliar');
    auth.modoQa.set(true);
    const api = firstValueFrom(http.get(`${environment.apiUrl}/algo`));
    const req = ctrl.expectOne(`${environment.apiUrl}/algo`);
    expect(req.request.headers.get(HEADER_VER_COMO)).toBe('Auxiliar');
    req.flush({});
    await api;
    const fuera = firstValueFrom(http.get('https://otro.example/x'));
    const otra = ctrl.expectOne('https://otro.example/x');
    expect(otra.request.headers.has(HEADER_VER_COMO)).toBe(false);
    otra.flush({});
    await fuera;
  });

  it('forgets the choice when the API refuses the header', async () => {
    const { auth, http, ctrl } = preparar(true);
    auth.verComo.set('Jefe');
    auth.modoQa.set(true);
    localStorage.setItem('upds.ver-como', 'Jefe');
    const peticion = firstValueFrom(http.get(`${environment.apiUrl}/algo`)).catch(() => null);
    ctrl.expectOne(`${environment.apiUrl}/algo`).flush({ detail: QA_SOLO_DEVELOPER }, { status: 403, statusText: 'Forbidden' });
    await peticion;
    expect(auth.verComo()).toBeNull();
    expect(auth.cabeceraVerComo()).toBeNull();
    expect(localStorage.getItem('upds.ver-como')).toBeNull();
    // The real perfil is read again, without the header
    expect(ctrl.expectOne(ME).request.headers.has(HEADER_VER_COMO)).toBe(false);
  });

  it('a read-only 403 keeps the choice', async () => {
    const { auth, http, ctrl } = preparar(true);
    auth.verComo.set('Jefe');
    auth.modoQa.set(true);
    const peticion = firstValueFrom(http.post(`${environment.apiUrl}/algo`, {})).catch(() => null);
    ctrl.expectOne(`${environment.apiUrl}/algo`).flush({ detail: 'Modo QA: solo lectura.' }, { status: 403, statusText: 'Forbidden' });
    await peticion;
    expect(auth.verComo()).toBe('Jefe');
  });

  it('on start, a stored QA choice reloads the perfil with the header once the account is a developer', async () => {
    localStorage.setItem(TOKEN_KEY, 'token');
    localStorage.setItem('upds.ver-como', 'Decano');
    localStorage.setItem('upds.ver-como-qa', '1');
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting(), provideRouter([])],
    });
    const auth = TestBed.inject(AuthService);
    const ctrl = TestBed.inject(HttpTestingController);
    const base = { usuario_id: 1, perfil_id: 'p1', nombre_completo: 'D', correo: 'd@x', activo: true, turno_habitual: null, sabado_rotativo: false, can_view_dashboard: false, es_developer: true };
    const listo = auth.inicializar();
    const primera = ctrl.expectOne(ME);
    expect(primera.request.headers.has(HEADER_VER_COMO)).toBe(false);
    primera.flush({ ...base, rol: 'tecnico', role: 'Tecnico', permisos: TODO, ver_como: null });
    await Promise.resolve();
    await Promise.resolve();
    const segunda = ctrl.expectOne(ME);
    expect(segunda.request.headers.get(HEADER_VER_COMO)).toBe('Decano');
    segunda.flush({ ...base, rol: 'decano', role: 'Decano', permisos: DECANO, excepciones: [], ver_como: 'Decano' });
    await listo;
    expect(auth.qaActivo()).toBe(true);
    expect(auth.role()).toBe('Decano');
    expect(auth.permisosMenu()).toEqual(DECANO);
  });
});
