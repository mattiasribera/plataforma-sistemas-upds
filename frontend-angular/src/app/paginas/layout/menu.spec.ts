import { describe, expect, it } from 'vitest';
import type { RolSoporte } from '../../core/modelos';
import type { MapaPermisos } from '../../core/permisos';
import { sesionPrueba } from '../../testing/sesion-prueba';
import { menuVisible, rutaActiva, rutaMenuActiva } from './menu';

/** Routes and quick actions of the sidebar the session sees */
function entradas(role: RolSoporte, permisos: MapaPermisos, excepciones: string[] = []): string[] {
  return menuVisible(sesionPrueba(role, permisos, excepciones)).flatMap((g) => [
    ...(g.acciones ?? []).map((a) => `accion:${a.accion}`),
    ...g.items.map((i) => i.ruta),
  ]);
}

describe('menuVisible', () => {
  it('has no Novedades entry for any role (the feature was removed)', () => {
    const roles: RolSoporte[] = ['Jefe', 'Encargado', 'Auxiliar', 'Tecnico', 'Decano'];
    for (const role of roles) {
      expect(entradas(role, { novedades: 'editar' } as unknown as MapaPermisos, ['novedades'])).not.toContain('/novedades');
    }
  });

  it('Inicio Soporte is a view of the Jefe home, not a second sidebar entry', () => {
    expect(entradas('Jefe', { soporte_atenciones: 'editar' })).not.toContain('/soporte/inicio');
    // The Técnico lands there: it is his "Inicio", listed once
    expect(entradas('Tecnico', { soporte_atenciones: 'editar' }).filter((r) => r === '/soporte/inicio')).toHaveLength(1);
  });

  it('shows an entry when the module reaches ver and the role is not in `fuera`', () => {
    expect(entradas('Encargado', { objetos_perdidos: 'ver' })).toContain('/objetos-perdidos');
    expect(entradas('Encargado', {})).not.toContain('/objetos-perdidos');
  });

  it('honours the minimum level of the entry', () => {
    // /horario needs mi_turno editar
    expect(entradas('Auxiliar', { mi_turno: 'ver' })).not.toContain('/horario');
    expect(entradas('Auxiliar', { mi_turno: 'editar' })).toContain('/horario');
  });

  it('an override shows the entry to a role outside `fuera`', () => {
    // Técnico has no usuarios by default; the entry has no `fuera`
    expect(entradas('Tecnico', {})).not.toContain('/usuarios');
    expect(entradas('Tecnico', { usuarios: 'ver' })).toContain('/usuarios');
  });

  it('shows Usuarios to the Jefe, the Encargado and the Auxiliar, like its guard', () => {
    expect(entradas('Jefe', { usuarios: 'editar' })).toContain('/usuarios');
    expect(entradas('Encargado', { equipo: 'editar' })).toContain('/usuarios');
    expect(entradas('Auxiliar', {})).toContain('/usuarios');
    expect(entradas('Decano', {})).not.toContain('/usuarios');
    expect(entradas('Tecnico', {})).not.toContain('/usuarios');
  });

  it('`fuera` hides role-default access, but a per-user exception always shows the entry', () => {
    // /objetos-perdidos has fuera = Jefe, Técnico (NO_LABS)
    expect(entradas('Tecnico', { objetos_perdidos: 'editar' })).not.toContain('/objetos-perdidos');
    expect(entradas('Tecnico', { objetos_perdidos: 'editar' }, ['objetos_perdidos'])).toContain('/objetos-perdidos');
    // Configuración is out of the Decano's sidebar by default; an exception brings it in
    expect(entradas('Decano', { catalogos: 'ver' })).not.toContain('/configuracion');
    expect(entradas('Decano', { catalogos: 'ver' }, ['catalogos'])).toContain('/configuracion');
    expect(entradas('Encargado', { catalogos: 'ver' })).toContain('/configuracion');
  });

  it('an exception shows a page once even if it has a copy per role group', () => {
    // /laboratorios: Operación copy has fuera Jefe, Supervisión copy has fuera everyone else
    const rutas = entradas('Tecnico', { laboratorios: 'ver' }, ['laboratorios']);
    expect(rutas.filter((r) => r === '/laboratorios')).toHaveLength(1);
  });

  it('Vencimientos follows its module: Jefe by default, others only by exception', () => {
    expect(entradas('Jefe', { vencimientos: 'editar' })).toContain('/vencimientos');
    expect(entradas('Encargado', { vencimientos: 'sin_acceso' })).not.toContain('/vencimientos');
    expect(entradas('Encargado', { vencimientos: 'ver' }, ['vencimientos'])).toContain('/vencimientos');
  });

  it('Inventario and Insumos are being retired: out of the Jefe and Técnico sidebars unless granted by exception', () => {
    const soporte = (role: RolSoporte, permisos: MapaPermisos, exc: string[] = []) =>
      menuVisible(sesionPrueba(role, permisos, exc)).find((g) => g.clave === 'soporte')?.items.map((i) => i.ruta) ?? [];
    expect(soporte('Tecnico', { soporte_atenciones: 'editar', inventario: 'editar' })).not.toContain('/inventario');
    expect(soporte('Jefe', { inventario: 'editar' })).not.toContain('/inventario');
    expect(soporte('Jefe', { inventario: 'editar' }, ['inventario'])).toContain('/inventario');
    expect(entradas('Encargado', { inventario: 'sin_acceso' })).not.toContain('/inventario');
    expect(entradas('Auxiliar', { inventario: 'ver' }, ['inventario'])).toContain('/inventario');
    expect(soporte('Tecnico', { soporte_atenciones: 'editar', inventario: 'editar' })).not.toContain('/inventario/insumos');
    expect(entradas('Encargado', { inventario: 'sin_acceso' })).not.toContain('/inventario/insumos');
  });

  it('Actas de entrega are being retired: out of the Jefe and Técnico sidebars unless granted by exception', () => {
    const soporte = (role: RolSoporte, permisos: MapaPermisos, exc: string[] = []) =>
      menuVisible(sesionPrueba(role, permisos, exc)).find((g) => g.clave === 'soporte')?.items.map((i) => i.ruta) ?? [];
    expect(soporte('Tecnico', { soporte_atenciones: 'editar', inventario: 'editar', actas: 'editar' })).not.toContain('/actas');
    expect(soporte('Jefe', { actas: 'editar' })).not.toContain('/actas');
    expect(soporte('Jefe', { actas: 'editar' }, ['actas'])).toContain('/actas');
    expect(entradas('Encargado', { actas: 'sin_acceso' })).not.toContain('/actas');
    expect(rutaMenuActiva(['/', '/inventario', '/actas'], '/actas/12')).toBe('/actas');
  });

  it('Mantenimiento preventivo: under Pendiente for inventario and the lab roles, once', () => {
    const grupo = (clave: string, role: RolSoporte, permisos: MapaPermisos) =>
      menuVisible(sesionPrueba(role, permisos, [])).find((g) => g.clave === clave)?.items.map((i) => i.ruta) ?? [];
    expect(grupo('pendiente', 'Tecnico', { inventario: 'editar', laboratorios: 'ver' })).toContain('/mantenimiento');
    expect(grupo('soporte', 'Tecnico', { inventario: 'editar', laboratorios: 'ver' })).not.toContain('/mantenimiento');
    // On hold until the team decides its future: under Pendiente for every role, not under Laboratorios
    expect(grupo('pendiente', 'Encargado', { laboratorios: 'editar' })).toContain('/mantenimiento');
    expect(grupo('laboratorios', 'Encargado', { laboratorios: 'editar' })).not.toContain('/mantenimiento');
    expect(grupo('pendiente', 'Auxiliar', { laboratorios: 'ver' })).toContain('/mantenimiento');
    expect(entradas('Jefe', { inventario: 'editar', laboratorios: 'editar' }).filter((r) => r === '/mantenimiento')).toHaveLength(1);
  });

  it('Mantenimiento preventivo shows for whoever the API lets read plans: laboratorios ver or inventario ver', () => {
    // Same rule as the route guard and GET /mantenimiento/planes (ver of the objetivo's module)
    expect(entradas('Auxiliar', { laboratorios: 'ver' })).toContain('/mantenimiento');
    expect(entradas('Encargado', { laboratorios: 'ver' })).toContain('/mantenimiento');
    expect(entradas('Tecnico', { inventario: 'ver' })).toContain('/mantenimiento');
    expect(entradas('Auxiliar', { laboratorios: 'sin_acceso', inventario: 'sin_acceso' })).not.toContain('/mantenimiento');
  });

  it('the Decano does not see Mantenimiento preventivo or Bloc de notas', () => {
    const permisos: MapaPermisos = { laboratorios: 'ver', inventario: 'ver' };
    const rutas = entradas('Decano', permisos);
    expect(rutas).not.toContain('/mantenimiento');
    expect(rutas).not.toContain('/cuenta/notas');
    expect(rutas).toContain('/cuenta/perfil');
    // A per-user exception brings back the module-backed pages (same rule as their route guard)
    expect(entradas('Decano', permisos, ['laboratorios'])).toContain('/mantenimiento');
    expect(entradas('Decano', permisos, ['inventario'])).toContain('/mantenimiento');
  });

  it('other roles keep Mantenimiento preventivo and Bloc de notas', () => {
    const rutas = entradas('Encargado', { laboratorios: 'editar' });
    expect(rutas).toContain('/mantenimiento');
    expect(rutas).toContain('/cuenta/notas');
    expect(entradas('Tecnico', { inventario: 'editar' })).toContain('/mantenimiento');
    expect(entradas('Jefe', {})).toContain('/cuenta/notas');
  });

  it('Decano: Nueva asignación, Evento, Inicio, Registros, then Mi cuenta', () => {
    // His default permission map
    const permisos: MapaPermisos = {
      horario_academico: 'editar', mi_turno: 'ver', guias: 'ver', tablero: 'ver', laboratorios: 'ver',
      software: 'ver', catalogos: 'ver', soporte_atenciones: 'editar', sugerencias: 'ver',
    };
    expect(entradas('Decano', permisos)).toEqual([
      'accion:asignacion', 'accion:evento', '/', '/registros',
      '/cuenta/perfil', '/cuenta/google', '/sugerencias',
    ]);
  });

  it('Laboratorios is out of the Decano sidebar unless a per-user exception grants it', () => {
    expect(entradas('Decano', { laboratorios: 'ver' })).not.toContain('/laboratorios');
    const rutas = entradas('Decano', { laboratorios: 'ver' }, ['laboratorios']);
    expect(rutas.filter((r) => r === '/laboratorios')).toHaveLength(1);
  });

  it('Guías rápidas is out of every sidebar unless a per-user exception grants it', () => {
    for (const role of ['Jefe', 'Encargado', 'Auxiliar', 'Tecnico', 'Decano'] as RolSoporte[]) {
      expect(entradas(role, { guias: 'editar' })).not.toContain('/guias');
    }
    expect(entradas('Auxiliar', { guias: 'ver' }, ['guias'])).toContain('/guias');
  });

  it('Software en laboratorios follows its API: equipo editar or software editar', () => {
    expect(entradas('Encargado', { software: 'editar', equipo: 'editar' })).toContain('/dashboard-software');
    expect(entradas('Jefe', { software: 'editar' })).toContain('/dashboard-software');
    // equipo editar alone reaches GET /dashboard/software and the route guard
    expect(entradas('Encargado', { equipo: 'editar', software: 'ver' })).toContain('/dashboard-software');
    expect(entradas('Tecnico', { software: 'ver' })).not.toContain('/dashboard-software');
    expect(entradas('Auxiliar', { equipo: 'ver', software: 'ver' })).not.toContain('/dashboard-software');
  });

  it('Pendientes is being retired: hidden by default, an exception still shows it with its count', () => {
    expect(entradas('Tecnico', { soporte_atenciones: 'editar' })).not.toContain('/soporte/pendientes');
    expect(entradas('Jefe', { soporte_atenciones: 'ver' })).not.toContain('/soporte/pendientes');
    expect(entradas('Decano', { soporte_atenciones: 'ver' })).not.toContain('/soporte/pendientes');
    const item = menuVisible(sesionPrueba('Tecnico', { soporte_atenciones: 'ver' }, ['soporte_atenciones']))
      .flatMap((g) => g.items)
      .find((i) => i.ruta === '/soporte/pendientes');
    expect(item?.contador).toBe('pendientesSoporte');
  });

  it('an exception that removes access is not shown', () => {
    expect(entradas('Encargado', { objetos_perdidos: 'sin_acceso' }, [])).not.toContain('/objetos-perdidos');
  });

  it('quick actions follow the same rule', () => {
    expect(entradas('Decano', { horario_academico: 'editar' })).toContain('accion:asignacion');
    expect(entradas('Decano', { horario_academico: 'ver' })).not.toContain('accion:asignacion');
    expect(entradas('Jefe', { horario_academico: 'editar' })).not.toContain('accion:asignacion');
  });

  it('drops groups with nothing visible and keeps own-account pages without a module (the Auxiliar also reads the team list)', () => {
    const grupos = menuVisible(sesionPrueba('Auxiliar', {}));
    expect(grupos.every((g) => g.items.length > 0 || (g.acciones?.length ?? 0) > 0)).toBe(true);
    expect(grupos.flatMap((g) => g.items.map((i) => i.ruta))).toEqual(['/usuarios', '/cuenta/perfil', '/cuenta/google', '/cuenta/notas']);
  });
});

describe('rutaActiva', () => {
  it('matches the page and its sub-pages, ignoring query and hash', () => {
    expect(rutaActiva('/laboratorios', '/laboratorios/5?tab=pcs')).toBe(true);
    expect(rutaActiva('/laboratorios', '/laboratorios-x')).toBe(false);
    expect(rutaActiva('/', '/#top')).toBe(true);
    expect(rutaActiva('/', '/dia')).toBe(false);
  });
});

describe('rutaMenuActiva', () => {
  it('picks the most specific entry, so a sub-section does not light its parent too', () => {
    const rutas = ['/', '/inventario', '/inventario/insumos', '/soporte/pendientes'];
    expect(rutaMenuActiva(rutas, '/inventario/insumos?bajo_minimo=1')).toBe('/inventario/insumos');
    expect(rutaMenuActiva(rutas, '/inventario/activos/7')).toBe('/inventario');
    expect(rutaMenuActiva(rutas, '/')).toBe('/');
    expect(rutaMenuActiva(rutas, '/otra')).toBeNull();
  });
});

describe('menuVisible for a developer account', () => {
  const COMPLETO: MapaPermisos = { soporte_atenciones: 'editar', usuarios: 'editar', auditoria: 'ver', catalogos: 'editar', equipo: 'editar' };
  const DEL_ROL: MapaPermisos = { soporte_atenciones: 'editar' };

  function developer(modo: boolean, excepciones: string[] = []) {
    const auth = sesionPrueba('Tecnico', COMPLETO, excepciones);
    auth.perfil.update((p) => (p ? { ...p, es_developer: true, permisos_base: DEL_ROL } : p));
    auth.modoDeveloper.set(modo);
    return menuVisible(auth).flatMap((g) => g.items.map((i) => i.ruta));
  }

  it('shows the plain view of the role with the mode off, exceptions included', () => {
    const rutas = developer(false, ['usuarios', 'auditoria']);
    expect(rutas).toEqual(entradas('Tecnico', DEL_ROL).filter((r) => !r.startsWith('accion:')));
    expect(rutas).not.toContain('/usuarios');
    expect(rutas).not.toContain('/configuracion');
  });

  it('shows every screen with the mode on', () => {
    const rutas = developer(true);
    expect(rutas).toContain('/usuarios');
    expect(rutas).toContain('/configuracion');
  });

  it('leaves a plain account alone whatever the stored mode says', () => {
    const auth = sesionPrueba('Tecnico', DEL_ROL);
    auth.modoDeveloper.set(true);
    expect(menuVisible(auth).flatMap((g) => g.items.map((i) => i.ruta))).toEqual(entradas('Tecnico', DEL_ROL).filter((r) => !r.startsWith('accion:')));
  });
});
