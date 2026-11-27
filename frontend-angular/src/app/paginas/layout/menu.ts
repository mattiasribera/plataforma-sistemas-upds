import type { AuthService } from '../../core/auth.service';
import type { RolSoporte } from '../../core/modelos';
import { accesoUsuarios, alcanza, ModuloPermiso, NivelPermiso } from '../../core/permisos';
import { RUTA_CENTRO, RUTA_GRILLA, RUTA_INICIO_SOPORTE, RUTA_MI_TURNO, rutaInicio } from '../../core/rutas-inicio';

/**
 * Sidebar entry rules. Access comes from the session's permission map (`modulo` at `nivel`,
 * the same module the route guard checks); `fuera` only de-clutters: roles that hold the
 * module by default but do not need the entry day to day. A per-user exception always wins:
 * a module granted to this person shows its entry even for a role in `fuera` (once, if the
 * page has a copy per role group), and an exception that removes access hides it.
 */
interface Enfocable {
  /** Permission module of the page; missing means every signed-in user (own account pages) */
  modulo?: ModuloPermiso;
  /** Minimum level (default `ver`) */
  nivel?: NivelPermiso;
  /** Other module/level pairs that also grant the page (same list as the guard's `exigirModulo` alternatives) */
  alternativas?: readonly (readonly [ModuloPermiso, NivelPermiso])[];
  /** Extra condition that is not a permission (role landing) */
  visible?: (auth: AuthService) => boolean;
  /** Roles whose sidebar leaves the entry out by default (focus of each role); a per-user exception overrides it */
  fuera?: readonly RolSoporte[];
  /** Modules whose per-user exception reveals the entry (default: `modulo`) */
  excepcionPor?: readonly ModuloPermiso[];
}

/** One sidebar link */
export interface ItemMenu extends Enfocable {
  ruta: string;
  etiqueta: string;
  /** Name registered in `ICONOS` (`app-icono`); unique inside each role's menu */
  icono: string;
  /** Live count shown next to the label (the layout resolves it) */
  contador?: ContadorMenu;
}

/** Counts a sidebar link can show */
export type ContadorMenu = 'pendientesSoporte';

/** Sidebar buttons that open a side-panel form instead of navigating */
export type AccionPanel = 'asignacion' | 'evento';

/** One sidebar button (quick action) */
export interface AccionMenu extends Enfocable {
  accion: AccionPanel;
  etiqueta: string;
  icono: string;
}

/** A collapsible sidebar section; hidden when nothing in it is visible */
export interface GrupoMenu {
  /** Stable key: DOM ids and the open/closed state in localStorage */
  clave: string;
  etiqueta: string;
  /** Quick actions shown above the links */
  acciones?: AccionMenu[];
  items: ItemMenu[];
}

/** Whether the session lands on the given route (role landing, see `rutaInicio`) */
const aterrizaEn = (ruta: string) => (a: AuthService) => rutaInicio(a) === ruta;

/** Everyone but the people on turno in the labs (Encargado, Auxiliar) */
const NO_TURNO: readonly RolSoporte[] = ['Jefe', 'Tecnico', 'Decano'];
/** Pages being retired (Pendientes, Inventario, Insumos, Actas de entrega, 2026-10): out of the Soporte
 *  sidebars; the routes stay until the team removes them, and an exception still shows them */
const SIN_RETIRADAS: readonly RolSoporte[] = ['Jefe', 'Tecnico'];
/** Roles outside the lab operation (Jefe supervises it, Técnico works in Soporte) */
const NO_LABS: readonly RolSoporte[] = ['Jefe', 'Tecnico'];
/** Lab day-to-day pages: the Decano only assigns schedules (keeps Registros) */
const SOLO_OPERACION_LABS: readonly RolSoporte[] = [...NO_LABS, 'Decano'];
/** Everyone but the Decano: his pages live in one short Asignaciones group */
const NO_DECANO: readonly RolSoporte[] = ['Jefe', 'Encargado', 'Auxiliar', 'Tecnico', 'Invitado'];

/**
 * The whole sidebar: each page maps to the permission module its route guard checks
 * (`app.routes.ts`). The same page may sit in a different group per role (e.g. Laboratorios
 * under Supervisión for the Jefe); `fuera` keeps one copy per role.
 */
export const GRUPOS_MENU: readonly GrupoMenu[] = [
  {
    clave: 'mi-dia',
    etiqueta: 'Mi día',
    items: [
      // "Inicio" is the role landing (`rutaInicio`): Centro de control (Jefe), Soporte home
      // (Técnico) or the lab day grid on `/` (Decano)
      { ruta: RUTA_CENTRO, etiqueta: 'Inicio', icono: 'inicio', visible: aterrizaEn(RUTA_CENTRO) },
      { ruta: RUTA_INICIO_SOPORTE, etiqueta: 'Inicio', icono: 'inicio', modulo: 'soporte_atenciones', visible: aterrizaEn(RUTA_INICIO_SOPORTE) },
      // The Decano has it under Asignaciones
      { ruta: '/', etiqueta: 'Inicio', icono: 'inicio', visible: aterrizaEn('/'), fuera: ['Decano'] },
      { ruta: RUTA_MI_TURNO, etiqueta: 'Mi turno', icono: 'miTurno', modulo: 'mi_turno', fuera: NO_TURNO },
      // Whoever does not land on the grid reaches it on its own route
      { ruta: RUTA_GRILLA, etiqueta: 'Calendario', icono: 'panel', modulo: 'horario_academico', visible: (a) => rutaInicio(a) !== '/', fuera: NO_TURNO },
      { ruta: '/turno', etiqueta: 'Cerrar turno', icono: 'cerrarTurno', modulo: 'cierre_turno', fuera: NO_LABS },
      { ruta: '/horario', etiqueta: 'Mi horario', icono: 'calendario', modulo: 'mi_turno', nivel: 'editar', fuera: [...NO_TURNO, 'Encargado'] },
    ],
  },
  {
    clave: 'asignaciones',
    etiqueta: 'Asignaciones',
    acciones: [
      { accion: 'asignacion', etiqueta: 'Nueva asignación', icono: 'agregar', modulo: 'horario_academico', nivel: 'editar', fuera: ['Jefe', 'Encargado'] },
      { accion: 'evento', etiqueta: 'Evento o defensa', icono: 'evento', modulo: 'horario_academico', nivel: 'editar', fuera: ['Jefe', 'Encargado'] },
    ],
    // The Decano's whole menu: quick actions, then Inicio and Registros
    items: [
      { ruta: '/', etiqueta: 'Inicio', icono: 'inicio', visible: aterrizaEn('/'), fuera: NO_DECANO },
      { ruta: '/registros', etiqueta: 'Registros', icono: 'registros', modulo: 'horario_academico', fuera: ['Jefe', 'Tecnico', 'Encargado', 'Auxiliar'] },
    ],
  },
  {
    clave: 'soporte',
    etiqueta: 'Soporte',
    items: [
      // The Técnico lands there ("Inicio"); the Jefe has it as the Soporte view of the Centro de control
      { ruta: RUTA_INICIO_SOPORTE, etiqueta: 'Inicio Soporte', icono: 'soporte', modulo: 'soporte_atenciones',
        visible: (a) => !aterrizaEn(RUTA_INICIO_SOPORTE)(a) && !aterrizaEn(RUTA_CENTRO)(a), fuera: ['Decano'] },
      { ruta: '/soporte/atenciones', etiqueta: 'Atenciones de soporte', icono: 'mantenimiento', modulo: 'soporte_atenciones', fuera: ['Decano'] },
      // My open tickets, with their count
      { ruta: '/soporte/pendientes', etiqueta: 'Pendientes', icono: 'pendientes', modulo: 'soporte_atenciones', fuera: [...SIN_RETIRADAS, 'Decano'], contador: 'pendientesSoporte' },
      // Jefe, and whoever has the dashboard flag (seeded as overrides)
      { ruta: '/soporte/dashboard', etiqueta: 'Dashboard', icono: 'dashboard', modulo: 'soporte_gestion' },
      { ruta: '/soporte/reportes', etiqueta: 'Reportes', icono: 'imprimir', modulo: 'soporte_gestion' },
      { ruta: '/soporte/jerarquia', etiqueta: 'Jerarquía', icono: 'capas', modulo: 'soporte_gestion' },
      { ruta: '/soporte/horarios', etiqueta: 'Horarios de técnicos', icono: 'hora', modulo: 'soporte_gestion' },
      // Office assets (PCs, printers, network gear outside the labs): Jefe and Técnicos by default
      { ruta: '/inventario', etiqueta: 'Inventario', icono: 'inventario', modulo: 'inventario', fuera: SIN_RETIRADAS },
      // Consumables and spare parts with their stock (same module)
      { ruta: '/inventario/insumos', etiqueta: 'Insumos', icono: 'insumo', modulo: 'inventario', fuera: SIN_RETIRADAS },
      // Delivery records of assets and insumos to an área (numbered, signed, PDF)
      { ruta: '/actas', etiqueta: 'Actas de entrega', icono: 'acta', modulo: 'actas', fuera: SIN_RETIRADAS },
    ],
  },
  {
    clave: 'laboratorios',
    etiqueta: 'Laboratorios',
    items: [
      { ruta: '/atenciones', etiqueta: 'Atenciones de laboratorio', icono: 'atencionLab', modulo: 'atenciones_labs', fuera: SOLO_OPERACION_LABS },
      { ruta: '/objetos-perdidos', etiqueta: 'Objetos perdidos', icono: 'objeto', modulo: 'objetos_perdidos', fuera: SOLO_OPERACION_LABS },
      // Hidden for every role (not used day to day); a per-user exception still shows it
      { ruta: '/guias', etiqueta: 'Guías rápidas', icono: 'guia', modulo: 'guias', fuera: [...NO_DECANO, 'Decano'] },
      { ruta: '/timeline', etiqueta: 'Actividad del día', icono: 'actividad', modulo: 'tablero', fuera: NO_TURNO },
      { ruta: '/laboratorios', etiqueta: 'Laboratorios', icono: 'laboratorio', modulo: 'laboratorios', fuera: ['Jefe', 'Decano'] },
      { ruta: '/software', etiqueta: 'Software', icono: 'software', modulo: 'software', fuera: NO_TURNO },
      { ruta: '/registros', etiqueta: 'Registros', icono: 'registros', modulo: 'horario_academico', fuera: NO_TURNO },
    ],
  },
  {
    clave: 'supervision',
    etiqueta: 'Supervisión',
    items: [
      // The Encargado has it in the Laboratorios group
      { ruta: '/laboratorios', etiqueta: 'Laboratorios', icono: 'laboratorio', modulo: 'laboratorios', fuera: ['Tecnico', 'Encargado', 'Auxiliar', 'Decano'] },
      { ruta: '/cierres', etiqueta: 'Cierres de turno', icono: 'cierre', modulo: 'equipo' },
      { ruta: '/checklists', etiqueta: 'Checklists de laboratorio', icono: 'historial', modulo: 'equipo' },
      { ruta: '/desempeno', etiqueta: 'Desempeño', icono: 'desempeno', modulo: 'desempeno' },
      { ruta: '/competencia', etiqueta: 'Competencia', icono: 'trofeo', modulo: 'desempeno' },
      { ruta: '/dashboard-laboratorios', etiqueta: 'Laboratorios por turno', icono: 'grafico', modulo: 'desempeno' },
      // Same alternatives as its guard and GET /dashboard/software: equipo editar or software editar (Jefe, Encargado)
      { ruta: '/dashboard-software', etiqueta: 'Software en laboratorios', icono: 'dashboardSoftware', modulo: 'equipo', nivel: 'editar',
        alternativas: [['software', 'editar']], excepcionPor: ['equipo', 'software'] },
      { ruta: '/auxiliares', etiqueta: 'Auxiliares', icono: 'usuarios', modulo: 'equipo' },
    ],
  },
  {
    clave: 'administracion',
    etiqueta: 'Administración',
    items: [
      // Jefe (all), Encargado (team accounts), Auxiliar (team list): same rule as its guard
      { ruta: '/usuarios', etiqueta: 'Usuarios', icono: 'cuentas', visible: (a) => accesoUsuarios(a.role(), a.permisosMenu()) },
      { ruta: '/auditoria', etiqueta: 'Auditoría', icono: 'historial', modulo: 'auditoria' },
      // Licences, certificates, warranties, contracts: Jefe by default (infrastructure)
      { ruta: '/vencimientos', etiqueta: 'Vencimientos', icono: 'vencimiento', modulo: 'vencimientos' },
      // Same alternatives as its guard: catalogues (catalogos) or the lab checklist (equipo
      // editar). The Decano reads the catalogues from the asignación form: not in his sidebar
      { ruta: '/configuracion', etiqueta: 'Configuración', icono: 'configuracion', visible: (a) => alcanza(a.permisosMenu(), 'equipo', 'editar') || alcanza(a.permisosMenu(), 'catalogos'), fuera: ['Decano'], excepcionPor: ['catalogos', 'equipo'] },
    ],
  },
  {
    clave: 'mi-cuenta',
    etiqueta: 'Mi cuenta',
    items: [
      { ruta: '/cuenta/perfil', etiqueta: 'Perfil', icono: 'docente' },
      { ruta: '/cuenta/google', etiqueta: 'Cuenta de Google', icono: 'clave' },
      // No module, so no exception brings it back to the Decano (route guarded the same way)
      { ruta: '/cuenta/notas', etiqueta: 'Bloc de notas', icono: 'notas', fuera: ['Decano'] },
      { ruta: '/sugerencias', etiqueta: 'Sugerencias', icono: 'sugerencia', modulo: 'sugerencias' },
    ],
  },
  {
    // Pages on hold until the team redesigns them: kept reachable at the bottom instead of deleted
    clave: 'pendiente',
    etiqueta: 'Pendiente',
    items: [
      // Preventive maintenance plans (offices and labs), to be redesigned so they no longer depend on
      // activos; lab readers still reach it from Laboratorios
      { ruta: '/mantenimiento', etiqueta: 'Mantenimiento preventivo', icono: 'preventivo', modulo: 'inventario', fuera: ['Decano'] },
      // Same page for the lab roles: the API lets laboratorios ver read the lab plans (editar manages).
      // Plans are not the Decano's work: out of his sidebar and route (`negarARoles`)
      { ruta: '/mantenimiento', etiqueta: 'Mantenimiento preventivo', icono: 'preventivo', modulo: 'laboratorios', fuera: SOLO_OPERACION_LABS },
    ],
  },
];

/** Access by the permission map and the extra condition (no role focus) */
function permitida(entrada: Enfocable, auth: AuthService): boolean {
  const permisos = auth.permisosMenu();
  const permitido = !entrada.modulo
    || alcanza(permisos, entrada.modulo, entrada.nivel ?? 'ver')
    || (entrada.alternativas ?? []).some(([modulo, nivel]) => alcanza(permisos, modulo, nivel));
  return permitido && (!entrada.visible || entrada.visible(auth));
}

/** Whether a per-user exception grants one of the entry's modules */
function porExcepcion(entrada: Enfocable, auth: AuthService): boolean {
  const excepciones = auth.excepcionesMenu();
  const modulos = entrada.excepcionPor ?? (entrada.modulo ? [entrada.modulo] : []);
  return modulos.some((m) => excepciones.includes(m));
}

/** Access plus role focus: entries in `fuera` only show when an exception grants them */
function mostrar(entrada: Enfocable, auth: AuthService): boolean {
  return permitida(entrada, auth) && (!entrada.fuera?.includes(auth.role()) || porExcepcion(entrada, auth));
}

/** Groups with only the entries the session sees; each page once; empty groups are dropped */
export function menuVisible(auth: AuthService): GrupoMenu[] {
  // Role-focus copies first, so an exception never duplicates a page already in the menu
  const enFoco = new Set(
    GRUPOS_MENU.flatMap((g) => g.items.filter((i) => permitida(i, auth) && !i.fuera?.includes(auth.role())).map((i) => i.ruta)),
  );
  const vistas = new Set<string>();
  return GRUPOS_MENU.map((g) => ({
    ...g,
    acciones: (g.acciones ?? []).filter((a) => mostrar(a, auth)),
    items: g.items.filter((i) => {
      const enFocoAqui = permitida(i, auth) && !i.fuera?.includes(auth.role());
      const ok = enFocoAqui || (mostrar(i, auth) && !enFoco.has(i.ruta));
      if (!ok || (vistas.has(i.ruta) && !enFocoAqui)) return false;
      vistas.add(i.ruta);
      return true;
    }),
  })).filter((g) => g.items.length > 0 || g.acciones.length > 0);
}

/** Whether `url` (path, query and hash allowed) is the item's page or one of its sub-pages */
export function rutaActiva(ruta: string, url: string): boolean {
  const camino = url.split(/[?#]/)[0] || '/';
  return ruta === '/' ? camino === '/' : camino === ruta || camino.startsWith(ruta + '/');
}

/** The entry the current page belongs to: the longest route that matches (null when none) */
export function rutaMenuActiva(rutas: readonly string[], url: string): string | null {
  let mejor: string | null = null;
  for (const ruta of rutas) {
    if (rutaActiva(ruta, url) && (mejor === null || ruta.length > mejor.length)) mejor = ruta;
  }
  return mejor;
}
