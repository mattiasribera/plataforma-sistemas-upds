import { Routes } from '@angular/router';
import { aterrizarPorRol, exigirAdmin, exigirInvitado, exigirModulo, exigirSesion, exigirUsuarios, negarARoles, soloSinSesion } from './core/guards';

/**
 * App routes. Each screen is guarded by its permission module (`exigirModulo`, `core/permisos.ts`);
 * the sidebar (`paginas/layout/menu.ts`) maps the same routes to the same modules.
 * Asignar, ceder y eventos se abren como paneles laterales.
 */
export const routes: Routes = [
  {
    path: 'login',
    title: 'Iniciar sesión',
    canActivate: [soloSinSesion],
    loadComponent: () => import('./paginas/login/login.component').then((m) => m.LoginComponent),
  },
  // Public legal pages (no session): Google requires them to publish the OAuth app
  { path: 'privacidad', title: 'Política de privacidad', loadComponent: () => import('./paginas/legal/privacidad.component').then((m) => m.PrivacidadComponent) },
  { path: 'terminos', title: 'Condiciones del servicio', loadComponent: () => import('./paginas/legal/terminos.component').then((m) => m.TerminosComponent) },
  {
    path: 'espera',
    title: 'Esperando rol',
    canActivate: [exigirInvitado],
    loadComponent: () => import('./paginas/login/espera.component').then((m) => m.EsperaComponent),
  },
  {
    path: '',
    canActivate: [exigirSesion],
    loadComponent: () => import('./paginas/layout/layout.component').then((m) => m.LayoutComponent),
    children: [
      // `data: { sinCatalogos: true }` lets a page render before the shared catalogs load (see
      // paginas/layout/rutas-sin-catalogos.ts): only for pages that do not read them synchronously.
      // `/` lands each role on its home (guard); the day grid also lives on `/dia` so it stays reachable for everyone
      { path: '', pathMatch: 'full', title: 'Inicio', canActivate: [aterrizarPorRol], loadComponent: () => import('./paginas/panel/panel.component').then((m) => m.PanelComponent) },
      { path: 'dia', title: 'Calendario', canActivate: [exigirModulo('horario_academico')], loadComponent: () => import('./paginas/panel/panel.component').then((m) => m.PanelComponent) },
      { path: 'mi-turno', title: 'Mi turno', data: { sinCatalogos: true }, canActivate: [exigirModulo('mi_turno')], loadComponent: () => import('./paginas/operacion/mi-turno.component').then((m) => m.MiTurnoComponent) },
      { path: 'turno', title: 'Cerrar turno', canActivate: [exigirModulo('cierre_turno')], loadComponent: () => import('./paginas/operacion/turno.component').then((m) => m.TurnoComponent) },
      { path: 'horario', title: 'Mi horario', canActivate: [exigirModulo('mi_turno', 'editar')], loadComponent: () => import('./paginas/operacion/horario.component').then((m) => m.HorarioComponent) },
      { path: 'atenciones', title: 'Atenciones de laboratorio', canActivate: [exigirModulo('atenciones_labs')], loadComponent: () => import('./paginas/operacion/atenciones.component').then((m) => m.AtencionesComponent) },
      { path: 'objetos-perdidos', title: 'Objetos perdidos', canActivate: [exigirModulo('objetos_perdidos')], loadComponent: () => import('./paginas/operacion/objetos-perdidos.component').then((m) => m.ObjetosPerdidosComponent) },
      // The labs board merged into Laboratorios (semáforo); old links and QR codes keep working
      { path: 'tablero-laboratorios', redirectTo: 'laboratorios' },
      { path: 'guias', title: 'Guías rápidas', canActivate: [exigirModulo('guias')], loadComponent: () => import('./paginas/operacion/guias.component').then((m) => m.GuiasComponent) },
      { path: 'checklists', title: 'Checklists de laboratorio', canActivate: [exigirModulo('equipo')], loadComponent: () => import('./paginas/operacion/checklists.component').then((m) => m.ChecklistsComponent) },
      { path: 'cierres', title: 'Cierres de turno', canActivate: [exigirModulo('equipo')], loadComponent: () => import('./paginas/operacion/cierres.component').then((m) => m.CierresComponent) },
      { path: 'timeline', title: 'Actividad del día', canActivate: [exigirModulo('tablero')], loadComponent: () => import('./paginas/operacion/timeline.component').then((m) => m.TimelineComponent) },
      { path: 'desempeno', title: 'Desempeño', canActivate: [exigirModulo('desempeno')], loadComponent: () => import('./paginas/operacion/desempeno.component').then((m) => m.DesempenoComponent) },
      { path: 'competencia', title: 'Competencia', canActivate: [exigirModulo('desempeno')], loadComponent: () => import('./paginas/operacion/competencia.component').then((m) => m.CompetenciaComponent) },
      { path: 'dashboard-laboratorios', title: 'Laboratorios por turno', canActivate: [exigirModulo('desempeno')], loadComponent: () => import('./paginas/operacion/dashboard-laboratorios.component').then((m) => m.DashboardLaboratoriosComponent) },
      { path: 'dashboard-software', title: 'Software en laboratorios', canActivate: [exigirModulo('equipo', 'editar', ['software', 'editar'])], loadComponent: () => import('./paginas/operacion/dashboard-software.component').then((m) => m.DashboardSoftwareComponent) },
      { path: 'auxiliares', title: 'Auxiliares', canActivate: [exigirModulo('equipo')], loadComponent: () => import('./paginas/operacion/auxiliares.component').then((m) => m.AuxiliaresComponent) },
      { path: 'laboratorios/:ambiente/etiquetas-qr', title: 'Etiquetas QR', canActivate: [exigirModulo('laboratorios')], loadComponent: () => import('./paginas/laboratorios/etiquetas-qr.component').then((m) => m.EtiquetasQrComponent) },
      { path: 'laboratorios/:ambiente/pc/:pc', title: 'Ficha de PC', canActivate: [exigirModulo('laboratorios')], loadComponent: () => import('./paginas/laboratorios/ficha-pc.component').then((m) => m.FichaPcComponent) },
      { path: 'laboratorios', title: 'Laboratorios', canActivate: [exigirModulo('laboratorios')], loadComponent: () => import('./paginas/laboratorios/laboratorios.component').then((m) => m.LaboratoriosComponent) },
      { path: 'software', title: 'Software de laboratorios', canActivate: [exigirModulo('software')], loadComponent: () => import('./paginas/laboratorios/software.component').then((m) => m.SoftwareComponent) },
      { path: 'registros', title: 'Registros', canActivate: [exigirModulo('horario_academico')], loadComponent: () => import('./paginas/registros/registros.component').then((m) => m.RegistrosComponent) },
      { path: 'auditoria', title: 'Auditoría', canActivate: [exigirModulo('auditoria')], loadComponent: () => import('./paginas/auditoria/auditoria.component').then((m) => m.AuditoriaComponent) },
      { path: 'centro', title: 'Centro de control', data: { sinCatalogos: true }, canActivate: [exigirAdmin], loadComponent: () => import('./paginas/centro/centro-control.component').then((m) => m.CentroControlComponent) },
      { path: 'soporte/inicio', title: 'Inicio de Soporte', data: { sinCatalogos: true }, canActivate: [exigirModulo('soporte_atenciones')], loadComponent: () => import('./paginas/soporte/inicio-soporte.component').then((m) => m.InicioSoporteComponent) },
      { path: 'soporte/atenciones', title: 'Atenciones de soporte', canActivate: [exigirModulo('soporte_atenciones')], loadComponent: () => import('./paginas/soporte/atenciones-soporte.component').then((m) => m.AtencionesSoporteComponent) },
      { path: 'soporte/atenciones/nueva', title: 'Nueva atención de Soporte', canActivate: [exigirModulo('soporte_atenciones', 'editar')], canDeactivate: [(c: { puedeSalir(): Promise<boolean> }) => c.puedeSalir()], loadComponent: () => import('./paginas/soporte/nueva-atencion-soporte.component').then((m) => m.NuevaAtencionSoporteComponent) },
      { path: 'soporte/pendientes', title: 'Pendientes de Soporte', canActivate: [exigirModulo('soporte_atenciones')], loadComponent: () => import('./paginas/soporte/pendientes-soporte.component').then((m) => m.PendientesSoporteComponent) },
      { path: 'soporte/dashboard', title: 'Dashboard de Soporte', canActivate: [exigirModulo('soporte_gestion')], loadComponent: () => import('./paginas/soporte/dashboard-soporte.component').then((m) => m.DashboardSoporteComponent) },
      { path: 'soporte/jerarquia', title: 'Jerarquía de Soporte', canActivate: [exigirModulo('soporte_gestion')], loadComponent: () => import('./paginas/soporte/jerarquia-soporte.component').then((m) => m.JerarquiaSoporteComponent) },
      { path: 'soporte/horarios', title: 'Horarios de técnicos', canActivate: [exigirModulo('soporte_gestion')], loadComponent: () => import('./paginas/soporte/horarios-tecnicos.component').then((m) => m.HorariosTecnicosComponent) },
      { path: 'soporte/reportes', title: 'Reportes de Soporte', canActivate: [exigirModulo('soporte_gestion')], loadComponent: () => import('./paginas/soporte/reportes-soporte.component').then((m) => m.ReportesSoporteComponent) },
      { path: 'sugerencias', title: 'Sugerencias', canActivate: [exigirModulo('sugerencias')], loadComponent: () => import('./paginas/sugerencias/sugerencias.component').then((m) => m.SugerenciasComponent) },
      { path: 'cuenta/perfil', title: 'Perfil', loadComponent: () => import('./paginas/cuenta/perfil.component').then((m) => m.PerfilComponent) },
      { path: 'cuenta/google', title: 'Cuenta de Google', loadComponent: () => import('./paginas/cuenta/cuenta-google.component').then((m) => m.CuentaGoogleComponent) },
      { path: 'cuenta/notas', title: 'Bloc de notas', canActivate: [negarARoles(['Decano'])], loadComponent: () => import('./paginas/cuenta/notas.component').then((m) => m.NotasComponent) },
      { path: 'vencimientos', title: 'Vencimientos', canActivate: [exigirModulo('vencimientos')], loadComponent: () => import('./paginas/vencimientos/vencimientos.component').then((m) => m.VencimientosComponent) },
      { path: 'inventario', title: 'Inventario', canActivate: [exigirModulo('inventario')], loadComponent: () => import('./paginas/inventario/inventario.component').then((m) => m.InventarioComponent) },
      // Hidden from the Decano like in the sidebar; an exception in either module re-opens it
      { path: 'mantenimiento', title: 'Mantenimiento preventivo', canActivate: [negarARoles(['Decano'], ['laboratorios', 'inventario']), exigirModulo('laboratorios', 'ver', ['inventario', 'ver'])], loadComponent: () => import('./paginas/mantenimiento/mantenimiento.component').then((m) => m.MantenimientoComponent) },
      { path: 'inventario/insumos/movimientos', title: 'Movimientos de insumos', canActivate: [exigirModulo('inventario')], loadComponent: () => import('./paginas/inventario/movimientos-insumos.component').then((m) => m.MovimientosInsumosComponent) },
      { path: 'inventario/insumos', title: 'Insumos', canActivate: [exigirModulo('inventario')], loadComponent: () => import('./paginas/inventario/insumos.component').then((m) => m.InsumosComponent) },
      { path: 'actas', title: 'Actas de entrega', canActivate: [exigirModulo('actas')], loadComponent: () => import('./paginas/actas/actas.component').then((m) => m.ActasComponent) },
      { path: 'actas/:id', title: 'Acta de entrega', canActivate: [exigirModulo('actas')], loadComponent: () => import('./paginas/actas/acta-detalle.component').then((m) => m.ActaDetalleComponent) },
      { path: 'inventario/activos/:id', title: 'Ficha de activo', canActivate: [exigirModulo('inventario')], loadComponent: () => import('./paginas/inventario/activo-ficha.component').then((m) => m.ActivoFichaComponent) },
      { path: 'usuarios', title: 'Usuarios', canActivate: [exigirUsuarios], loadComponent: () => import('./paginas/catalogos/usuarios.component').then((m) => m.UsuariosComponent) },
      // Catalogues (catalogos) and the lab checklist (equipo editar); the cards filter themselves
      { path: 'configuracion', title: 'Configuración', canActivate: [exigirModulo('catalogos', 'ver', ['equipo', 'editar'])], loadComponent: () => import('./paginas/configuracion/configuracion.component').then((m) => m.ConfiguracionComponent) },
    ],
  },
  { path: '**', redirectTo: '' },
];
