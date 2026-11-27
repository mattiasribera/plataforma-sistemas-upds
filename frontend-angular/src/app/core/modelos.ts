/**
 * Modelos (interfaces) que reflejan las tablas y funciones del esquema `horarios`.
 * Los nombres de columnas vienen de la base (snake_case); las propiedades
 * propias del frontend usan camelCase.
 */

import type { MapaPermisos } from './permisos';

/**
 * Rol of `horarios.perfiles` (the database uses it for permissions). The app
 * decides with the Soporte role (`RolSoporte`); this one only filters people.
 */
export type Rol = 'admin' | 'auxiliar' | 'decano' | 'encargado' | 'invitado' | 'tecnico';

/** Visible name of each perfiles rol (the encargado also works as an auxiliar and adds tickets) */
export const NOMBRE_ROL: Record<Rol, string> = {
  admin: 'Administrador',
  auxiliar: 'Auxiliar',
  decano: 'Decano',
  encargado: 'Encargado de auxiliares',
  invitado: 'Invitado',
  tecnico: 'Técnico',
};

/** Soporte role (`Usuarios.Role`): the single role model of this app */
export type RolSoporte = 'Jefe' | 'Encargado' | 'Auxiliar' | 'Tecnico' | 'Decano' | 'Invitado';

/** Soporte roles with their visible name (Invitado = no access, waiting) */
export const ROLES_SOPORTE: readonly { valor: RolSoporte; texto: string }[] = [
  { valor: 'Jefe', texto: 'Jefe (administrador)' },
  { valor: 'Encargado', texto: 'Encargado de auxiliares' },
  { valor: 'Auxiliar', texto: 'Auxiliar' },
  { valor: 'Tecnico', texto: 'Técnico' },
  { valor: 'Decano', texto: 'Decano' },
  { valor: 'Invitado', texto: 'Invitado (sin acceso)' },
];

/** Same table as the backend ROLE_MAP (one perfiles rol per Soporte role) */
export const ROL_DE_ROLE: Record<RolSoporte, Rol> = {
  Jefe: 'admin',
  Encargado: 'encargado',
  Auxiliar: 'auxiliar',
  Tecnico: 'tecnico',
  Decano: 'decano',
  Invitado: 'invitado',
};

/** Código de turno de trabajo */
export type TurnoCodigo = 'M' | 'MD' | 'T' | 'N';
/** How the attention was requested (Django LabAtenciones.MedioSolicitud) */
export type MedioSolicitud = 'Presencial' | 'WhatsApp';

/** Perfil del usuario del sistema */
export interface Perfil {
  id: string;
  /** Soporte user id (Usuarios.Id); only present in the own perfil */
  usuario_id?: number;
  nombre_completo: string;
  correo: string;
  rol: Rol;
  /** Soporte role; only present in the own perfil and in user management */
  role?: RolSoporte;
  /** Usuarios.CanViewDashboard; only present in the own perfil */
  can_view_dashboard?: boolean;
  /** Effective level per screen module; only present in the own perfil */
  permisos?: MapaPermisos;
  /** Modules this user reaches through a per-user exception; only in the own perfil */
  excepciones?: string[];
  activo: boolean;
  /** Turno habitual del auxiliar (solo informativo) */
  turno_habitual?: TurnoCodigo | null;
  /** Participa de la rotación del sábado */
  sabado_rotativo?: boolean;
  /** Email of the linked Google account (null = not linked); own perfil and user management */
  google_email?: string | null;
  /** Developer account (own perfil only): `permisos` is full, `permisos_base` is what the role alone gives */
  es_developer?: boolean;
  permisos_base?: MapaPermisos;
  /** Developer only: default levels of every perfiles rol, for the UI-only "Ver como" view */
  permisos_roles?: Record<string, MapaPermisos>;
}

/** Perfil con su usuario de Soporte (pantalla de gestión de usuarios) */
export interface UsuarioSistema extends Perfil {
  /** Id en `Usuarios` de Soporte (fuente única de identidad) */
  usuario_id: number;
  /** Soporte role */
  role: RolSoporte;
  /** Usuarios.Especialidad, shown in the team list */
  especialidad?: string | null;
}

export interface Carrera {
  id: number;
  nombre: string;
  sigla: string | null;
  color: string;
  activo: boolean;
}

export interface Docente {
  id: number;
  nombres: string;
  apellidos: string;
  carnet: string | null;
  telefono: string | null;
  correo: string | null;
  activo: boolean;
  /** Relaciones embebidas (opcionales según la consulta) */
  docente_carreras?: { carrera_id: number }[];
  docente_materias?: { materia_id: number }[];
}

export interface Materia {
  id: number;
  nombre: string;
  sigla: string | null;
  requiere_laboratorio: boolean;
  activo: boolean;
}

export type TipoAmbiente = 'laboratorio' | 'aula' | 'auditorio' | 'otro';
export type EstadoAmbiente = 'activo' | 'mantenimiento' | 'baja';

export interface Ambiente {
  id: number;
  codigo: string;
  nombre: string | null;
  tipo: TipoAmbiente;
  capacidad: number;
  tipo_equipo: string | null;
  ubicacion: string | null;
  estado: EstadoAmbiente;
  color: string;
  orden: number;
  /** Lab hardware sheet (G8): declared standard spec; real per-PC values are in AmbientePc */
  procesador?: string | null;
  ram?: string | null;
  almacenamiento?: string | null;
  marca?: string | null;
  gpu?: string | null;
  monitores?: string | null;
  sillas?: number | null;
  pcs_estudiantes?: number | null;
  pcs_docentes?: number | null;
  /** Warn the encargados and the staff on shift when a class starts and nobody opened the lab (0055) */
  alerta_sin_apertura?: boolean;
}

/** Lab hardware sheet sent to PUT /ambientes/{id}/ficha (replaces it; null clears, except capacidad) */
export interface FichaLaboratorio {
  procesador: string | null;
  ram: string | null;
  almacenamiento: string | null;
  marca: string | null;
  gpu: string | null;
  monitores: string | null;
  sillas: number | null;
  capacidad: number | null;
  pcs_estudiantes: number | null;
  pcs_docentes: number | null;
}

export type EstadoPc = 'operativa' | 'inactiva' | 'mantenimiento' | 'baja';

/** Una PC del inventario de un laboratorio */
export interface AmbientePc {
  id: number;
  ambiente_id: number;
  etiqueta: string;
  procesador: string | null;
  ram: string | null;
  almacenamiento: string | null;
  estado: EstadoPc;
  notas: string | null;
  orden: number;
  /** PC de la mesa del docente (PCDOCENTE1…) */
  es_docente: boolean;
  /** Solo si está de baja: por qué, cuándo y quién */
  motivo_baja: string | null;
  baja_en: string | null;
  baja_por: string | null;
  /** Último cambio de estado: quién, cuándo y qué se reparó / por qué */
  estado_por: string | null;
  estado_en: string | null;
  estado_detalle: string | null;
  /** Inventario (0037): código de activo (único), serie, marca… fechas ISO `yyyy-mm-dd` */
  codigo_activo: string | null;
  numero_serie: string | null;
  marca: string | null;
  modelo: string | null;
  monitor: string | null;
  perifericos: string | null;
  fecha_compra: string | null;
  garantia_hasta: string | null;
  mac: string | null;
  ip: string | null;
  cambio?: { nombre_completo: string } | null;
}

/** Campos de texto del inventario de una PC, en el orden del formulario */
export const CAMPOS_INVENTARIO_PC = [
  { campo: 'codigo_activo', etiqueta: 'Código de activo', max: 40, ejemplo: 'Ej: UPDS-000123' },
  { campo: 'numero_serie', etiqueta: 'N.º de serie', max: 60, ejemplo: 'Ej: 5CG1234XYZ' },
  { campo: 'marca', etiqueta: 'Marca', max: 60, ejemplo: 'Ej: Dell' },
  { campo: 'modelo', etiqueta: 'Modelo', max: 60, ejemplo: 'Ej: OptiPlex 7090' },
  { campo: 'monitor', etiqueta: 'Monitor', max: 120, ejemplo: 'Ej: Dell 22" P2219H' },
  { campo: 'perifericos', etiqueta: 'Periféricos', max: 300, ejemplo: 'Ej: teclado y mouse Logitech' },
  { campo: 'mac', etiqueta: 'MAC', max: 17, ejemplo: 'Ej: A4:BB:6D:01:02:0F' },
  { campo: 'ip', etiqueta: 'IP', max: 45, ejemplo: 'Ej: 10.10.4.21' },
] as const satisfies readonly { campo: keyof AmbientePc; etiqueta: string; max: number; ejemplo: string }[];

export interface SistemaAcademico {
  id: number;
  codigo: string;
  nombre: string;
  dias_permitidos: number[];
  /** 'dias' = se marcan los días (modular); 'rango' = inicio y fin (semestral) */
  modo_fechas: 'dias' | 'rango';
  meses_duracion: number | null;
  meses_maximo: number | null;
  dias_sugeridos: number | null;
  color: string;
  activo: boolean;
}

export interface BloqueHorario {
  id: number;
  nombre: string;
  turno: 'M' | 'MD' | 'T' | 'N';
  hora_inicio: string;
  hora_fin: string;
  orden: number;
}

export interface Feriado {
  fecha: string;
  descripcion: string;
}

export interface TipoReserva {
  id: number;
  codigo: string;
  nombre: string;
  prioridad: number;
  color: string;
}

export interface AsignacionHorario {
  id: number;
  asignacion_id: number;
  dia_semana: number;
  hora_inicio: string;
  hora_fin: string;
  ambiente_id: number;
  /** Days this class goes to another lab/room or is suspended (GET /asignaciones embeds them) */
  reubicaciones?: Pick<Reubicacion, 'fecha' | 'ambiente_destino_id' | 'aula_destino' | 'motivo'>[];
}

export interface Asignacion {
  id: number;
  sistema_id: number;
  docente_id: number;
  materia_id: number;
  carrera_id: number;
  grupo: string | null;
  fecha_inicio: string;
  fecha_fin: string;
  observacion: string | null;
  horarios?: AsignacionHorario[];
  /** Días marcados (solo modular) */
  fechas?: { fecha: string }[];
  docente?: Docente;
  materia?: Materia;
  carrera?: Carrera;
}

export interface Cesion {
  id: number;
  asignacion_horario_id: number;
  docente_receptor_id: number;
  carrera_receptor_id: number | null;
  materia_receptor: string | null;
  motivo: string;
  /** Aula a la que se va el docente que cede (texto) */
  aula_destino: string | null;
  /** Cesiones guardadas juntas (varios horarios de la misma clase) */
  lote: string;
  fechas?: { fecha: string }[];
  receptor?: Docente;
  horario?: AsignacionHorario & { asignacion?: Asignacion };
}

export interface ReservaHorario {
  id?: number;
  reserva_id?: number;
  ambiente_id: number;
  fecha: string;
  hora_inicio: string;
  hora_fin: string;
}

export interface Reserva {
  id: number;
  tipo_id: number;
  titulo: string;
  descripcion: string | null;
  responsable: string | null;
  carrera_id: number | null;
  /** Solo eventos: taller, conferencia, capacitacion u otros */
  categoria: string | null;
  horarios?: ReservaHorario[];
  reubicaciones?: Reubicacion[];
  tipo?: TipoReserva;
}

export interface Reubicacion {
  id: number;
  asignacion_horario_id: number;
  fecha: string;
  ambiente_destino_id: number | null;
  /** Aula (texto libre) a la que va el docente; no se controla su ocupación */
  aula_destino: string | null;
  hora_inicio: string | null;
  hora_fin: string | null;
  motivo: string;
  reserva_id: number | null;
  cesion_id: number | null;
}

// ---------------------------------------------------------------------
//  OPERACIÓN DE AUXILIARES: turnos, atenciones y mantenimiento
// ---------------------------------------------------------------------

export type EstadoTurno = 'abierto' | 'cerrado';

/** Jornada de trabajo del grupo de auxiliares (se abre y se cierra) */
export interface TurnoTrabajo {
  id: number;
  fecha: string;
  turno: TurnoCodigo;
  es_sabado_rotativo: boolean;
  estado: EstadoTurno;
  auxiliar_apertura_id: string | null;
  abierto_en: string;
  notas_apertura: string | null;
  auxiliar_cierre_id: string | null;
  cerrado_en: string | null;
  notas_cierre: string | null;
  /** Relaciones embebidas (opcionales según la consulta) */
  apertura?: { nombre_completo: string } | null;
  cierre?: { nombre_completo: string } | null;
}

/** Tipo de ticket (atención) */
/** Tipos de ticket (ver core/tickets.ts: categorías y formularios) */
export type TipoAtencion =
  | 'docente' | 'programas' | 'preventivo' | 'correctivo' | 'personal'
  /** Abrir / cerrar el laboratorio (un ticket por laboratorio) */
  | 'apertura_lab' | 'cierre_lab'
  /** Automático: lo deja el sistema al cambiar el estado de una PC */
  | 'cambio_estado';
export type EstadoAtencion = 'pendiente' | 'en_proceso' | 'resuelto';
/** Un ticket es individual (una PC/persona) o grupal (todo el lab / varios) */
export type AlcanceAtencion = 'individual' | 'grupal';

/** Ticket: pedido de un docente o trabajo del día (lo no resuelto es el pase de turno) */
export interface Atencion {
  id: number;
  turno_trabajo_id: number | null;
  ambiente_id: number | null;
  pc_id: number | null;
  docente_id: number | null;
  solicitante: string | null;
  tipo: TipoAtencion;
  alcance: AlcanceAtencion;
  /** Motivo del ticket */
  descripcion: string;
  /** Qué se hizo para resolverlo */
  solucion: string | null;
  /** Tickets creados juntos (una tarea en varias PCs) comparten el lote */
  lote: string | null;
  /** Otros auxiliares que ayudaron (ids de perfiles) */
  colaboradores: string[];
  /** Datos propios del formulario de cada tipo (DetallesTicket) */
  detalles: Record<string, unknown>;
  /** 1 = alta · 2 = media · 3 = baja */
  prioridad: number;
  estado: EstadoAtencion;
  auxiliar_id: string | null;
  creado_en: string;
  resuelto_por: string | null;
  resuelto_en: string | null;
  /** Shift of the ticket; the DB fills it from the open shift or the ticket time */
  turno: TurnoCodigo;
  medio_solicitud: MedioSolicitud;
  /** Registered by the auxiliar out of its turno of the day (set by the database) */
  fuera_de_turno?: boolean;
  /** Flagged urgent: alerts the people on turno and the Jefe (avisos) */
  urgente?: boolean;
  /** Ficha de reparación (correctivo): fallas del catálogo, otra falla, pieza y estados */
  fallas?: number[];
  falla_otra?: string | null;
  pieza?: string | null;
  estado_anterior?: EstadoPc | null;
  estado_final?: EstadoPc | null;
  /** Soporte ticket this lab ticket was escalated to (read-only, from the API) */
  soporte_id?: number | null;
  soporte_estado?: 'pendiente' | 'resuelta' | null;
  /** Guide applied (horarios.guias, B3) */
  guia_id?: number | null;
  /** Relaciones embebidas */
  ambiente?: { codigo: string } | null;
  pc?: { etiqueta: string } | null;
  docente?: { nombres: string; apellidos: string } | null;
  autor?: { nombre_completo: string } | null;
}

/** Tarea pendiente que deja un reporte de turno */
export interface TareaReporte {
  id: number;
  reporte_id: number;
  ambiente_id: number | null;
  descripcion: string;
  hecha: boolean;
  hecha_por: string | null;
  hecha_en: string | null;
  creado_en: string;
  /** Relaciones embebidas */
  ambiente?: { codigo: string } | null;
  ejecutor?: { nombre_completo: string } | null;
  reporte?: { turno: TurnoCodigo; fecha: string; autor?: { nombre_completo: string } | null } | null;
}

/** Reporte que deja cada turno: novedades y tareas pendientes */
/** Objeto encontrado en un laboratorio (con foto) y su entrega (con foto) */
export interface ObjetoPerdido {
  id: number;
  nombre: string;
  descripcion: string | null;
  ambiente_id: number;
  encontrado_en: string;
  encontrado_por: string | null;
  /** null cuando la foto ya se borró por antigüedad (9 meses) */
  foto_path: string | null;
  fotos_borradas_en?: string | null;
  estado: 'en_custodia' | 'entregado';
  entregado_a: string | null;
  entregado_documento: string | null;
  entregado_en: string | null;
  entregado_por: string | null;
  foto_entrega_path: string | null;
  observacion_entrega: string | null;
  /** Relaciones embebidas */
  ambiente?: { codigo: string; color: string } | null;
  encontro?: { nombre_completo: string } | null;
  entrego?: { nombre_completo: string } | null;
}

/** Pedido de un auxiliar para dar de baja una PC (lo resuelve admin/encargado) */
export type EstadoBaja = 'pendiente' | 'aprobada' | 'rechazada';
export const ESTADOS_BAJA: readonly EstadoBaja[] = ['pendiente', 'aprobada', 'rechazada'];

export interface SolicitudBaja {
  id: number;
  pc_id: number;
  atencion_id: number | null;
  motivo: string;
  estado: EstadoBaja;
  solicitado_por: string | null;
  solicitado_en: string;
  /** Profile id of whoever decided (the API sends no name) */
  resuelto_por?: string | null;
  resuelto_en?: string | null;
  /** Why it was rejected (null when approved) */
  respuesta: string | null;
  pc?: { etiqueta: string; ambiente?: { codigo: string } | null } | null;
  autor?: { nombre_completo: string } | null;
}

export interface ReporteTurno {
  id: number;
  fecha: string;
  turno: TurnoCodigo;
  /** Turno en que se hizo el reporte (por la hora de La Paz) */
  turno_realizado: TurnoCodigo | null;
  auxiliar_id: string | null;
  novedades: string | null;
  creado_en: string;
  /** PCs que el autor dio de baja durante el turno (las pone la base al cerrar) */
  pcs_baja?: PcBajaCierre[];
  /** Horario que tenía el turno al cerrarse y minutos de retraso del cierre */
  hora_inicio_turno?: string | null;
  hora_fin_turno?: string | null;
  minutos_retraso?: number | null;
  /** Foto del cierre (armario de llaves); se borra a los 30 días */
  foto_path?: string | null;
  foto_expira?: string | null;
  /** Validación del cierre (Jefe/Encargado, nunca el autor); editarlo lo vuelve a pendiente */
  estado?: EstadoCierre;
  validado_por?: string | null;
  validado_en?: string | null;
  /** Relaciones embebidas */
  autor?: { nombre_completo: string } | null;
  validador?: { nombre_completo: string } | null;
  tareas?: TareaReporte[];
  /** Open/close lab checklists of the report's day and turno (summary) */
  checklists?: ResumenChecklist[];
}

/** Summary of one open/close lab checklist: ok count and the items marked "problema" */
export interface ResumenChecklist {
  id: number;
  tipo: 'apertura' | 'cierre';
  ambiente_id: number | null;
  codigo: string | null;
  autor: string | null;
  ok: number;
  problemas: { texto: string; nota: string | null; atencion_id: number | null }[];
}

/** Estado de validación de un cierre de turno (reportes_turno.estado) */
export type EstadoCierre = 'pendiente' | 'validado' | 'rechazado';

/** Falla del catálogo para la ficha de reparación */
export type CategoriaFalla = 'hardware' | 'software' | 'perifericos' | 'red' | 'otro';
export interface FallaPc {
  id: number;
  nombre: string;
  categoria: CategoriaFalla;
  activo: boolean;
  orden: number;
}

/** Una ficha de reparación de una PC (lo que se manda a rpc_registrar_reparaciones) */
export interface FichaReparacion {
  pc_id: number;
  fallas: number[];
  falla_otra: string;
  diagnostico: string;
  correccion: string;
  pieza: string;
  estado_final: EstadoPc | null;
}

/** PC dada de baja que aparece en un cierre de turno */
export interface PcBajaCierre {
  etiqueta: string;
  lab: string | null;
  motivo: string | null;
  en: string;
}

/** Hora de inicio y fin de un turno (editable por admin y encargado) */
export interface HorarioTurno {
  turno: TurnoCodigo;
  /** 'HH:MM:SS' */
  hora_inicio: string;
  hora_fin: string;
}

/** Turno de un auxiliar a partir de una fecha (el vigente es el más reciente que ya llegó) */
export interface TurnoProgramado {
  id: number;
  perfil_id: string;
  turno: TurnoCodigo;
  /** 'YYYY-MM-DD' */
  desde: string;
  /** Relación embebida */
  perfil?: { nombre_completo: string } | null;
}

/** Saturday shifts (no night shift on Saturdays) */
export type TurnoSabado = 'M' | 'MD' | 'T';

/** One turno of a Saturday: its hours that day and who covers it */
export interface TurnoDeSabado {
  turno: TurnoCodigo;
  /** 'HH:MM:SS' (own hours of the date, else the usual shift hours) */
  hora_inicio: string;
  hora_fin: string;
  /** True when the date has its own hours for this turno */
  personalizado: boolean;
  auxiliares: { id: string; nombre_completo: string }[];
  /** Approved suplencias of this date and turno (perfil id and name of each side) */
  suplencias: { titular: { id: string; nombre_completo: string }; suplente: { id: string; nombre_completo: string } }[];
}

/** One Saturday of the planner (planned or not) */
export interface SabadoPlan {
  /** 'YYYY-MM-DD' */
  fecha: string;
  planificado: boolean;
  nota: string | null;
  turnos: TurnoDeSabado[];
}

/** Saturdays of a month with the usual hours of M/MD/T */
export interface SabadosMes {
  anio: number;
  mes: number;
  horarios: HorarioTurno[];
  sabados: SabadoPlan[];
}

/** Whole plan of one Saturday as it is saved (replaces the date) */
export interface SabadoGuardar {
  fecha: string;
  nota: string | null;
  turnos: { turno: TurnoSabado; hora_inicio?: string; hora_fin?: string; auxiliares: string[] }[];
}

/** Fila devuelta por fn_ocupaciones */
export interface Ocupacion {
  clave: string;
  origen: 'clase' | 'cesion' | 'reserva';
  fecha: string;
  hora_inicio: string;
  hora_fin: string;
  ambiente_id: number;
  docente_id: number | null;
  asignacion_id: number | null;
  asignacion_horario_id: number | null;
  cesion_id: number | null;
  reserva_id: number | null;
  reserva_horario_id: number | null;
  reubicacion_id: number | null;
  carrera_id: number | null;
  titulo: string;
  detalle: string;
  color: string;
  prioridad: number;
  estado: string;
  /**
   * Who ceded the lab in this slot (computed in the client): the holder of a
   * cesión or the classes relocated to free it. A class with any is shown as
   * "Ambiente cedido" (estado 'cedida').
   */
  desplazadas?: ClaseDesplazada[];
}

/** A class that left its lab one day (relocated or suspended) because the lab was taken */
export interface ClaseDesplazada {
  docente: string;
  materia: string;
  /** Lab or room it goes to (null = not given, or suspended) */
  destino: string | null;
  /** The class is not held that day */
  suspendida: boolean;
}

/** Fila devuelta por fn_verificar_choques */
export interface Choque {
  indice: number;
  tipo_choque: 'ambiente' | 'docente';
  fecha: string;
  hora_inicio: string;
  hora_fin: string;
  ambiente_id: number;
  docente_id: number | null;
  clave: string;
  origen: 'clase' | 'cesion' | 'reserva';
  titulo: string;
  detalle: string;
  asignacion_id: number | null;
  asignacion_horario_id: number | null;
  reserva_id: number | null;
  prioridad: number;
  mensaje: string;
  /** Horario completo de la ocupación existente */
  ocupacion_inicio: string;
  ocupacion_fin: string;
}

/** Fila devuelta por fn_conflictos */
export interface Conflicto {
  tipo_choque: 'ambiente' | 'docente';
  fecha: string;
  hora_inicio: string;
  hora_fin: string;
  ambiente_id: number | null;
  docente_id: number | null;
  clave_a: string; origen_a: string; titulo_a: string; detalle_a: string; ambiente_a: number;
  asignacion_a: number | null; horario_a: number | null; cesion_a: number | null; reserva_a: number | null;
  clave_b: string; origen_b: string; titulo_b: string; detalle_b: string; ambiente_b: number;
  asignacion_b: number | null; horario_b: number | null; cesion_b: number | null; reserva_b: number | null;
  mensaje: string;
}

/** Fila devuelta por fn_estado_ambientes */
export interface EstadoVivoAmbiente {
  ambiente_id: number;
  ocupado: boolean;
  titulo: string | null;
  detalle: string | null;
  origen: string | null;
  hora_inicio: string | null;
  hora_fin: string | null;
}

/** Candidato para fn_verificar_choques */
export interface CandidatoChoque {
  fecha?: string;
  dia_semana?: number;
  desde?: string;
  hasta?: string;
  hora_inicio: string;
  hora_fin: string;
  ambiente_id?: number | null;
  docente_id?: number | null;
}

/** Qué ignorar al verificar choques (lo que se está editando) */
export interface IgnorarChoque {
  asignacion_id?: number | null;
  reserva_id?: number | null;
  cesion_id?: number | null;
  asignacion_horario_ids?: number[];
  asignacion_horario_id?: number | null;
}

/** Software licence: Django's `Software.Licencia` plus upstream's script 48 values (migration 0046) */
export type LicenciaSoftware = 'gratuita' | 'mixta' | 'paga' | 'educativa' | 'suscripcion' | 'comercial' | 'sin_licencia' | 'por_verificar';
/** A program or an OS / ISO image */
export type TipoSoftware = 'programa' | 'iso';
/** State of one software on one PC; a PC without a record reads as "falta" */
export type EstadoSoftwarePc = 'instalado' | 'falta' | 'dañado';
/** Attention tipos a template can prefill (correctivo and cambio_estado have their own flows) */
export type TipoPlantilla = Extract<TipoAtencion, 'docente' | 'programas' | 'preventivo' | 'personal'>;

/** Software catalogue entry (horarios.software) with the labs that have it */
export interface Software {
  id: number;
  nombre: string;
  licencia: LicenciaSoftware;
  uso: string;
  esencial: boolean;
  docentes: boolean;
  activo: boolean;
  tipo: TipoSoftware;
  categoria: string | null;
  version: string | null;
  notas: string | null;
  /** ids of the labs (ambientes) where it is installed */
  ambientes: number[];
}

/** Writable fields of a software */
export type SoftwareNuevo = Omit<Software, 'id' | 'ambientes'>;

/** One software of the PC's lab with its state on that PC */
export interface SoftwarePc {
  software_id: number;
  nombre: string;
  estado: EstadoSoftwarePc;
  actualizado_en: string | null;
  /** nombre_completo of who set the state */
  actualizado_por: string | null;
}

/** Prefilled lab attention (horarios.plantillas_atencion, Django LabPlantillas) */
export interface PlantillaAtencion {
  id: number;
  nombre: string;
  tipo: TipoPlantilla;
  descripcion: string;
  solucion: string;
  turno: TurnoCodigo | null;
  activa: boolean;
}

export type PlantillaNueva = Omit<PlantillaAtencion, 'id'>;

/** Kind of event in the timeline of a ficha de PC */
export type TipoEventoPc = 'atencion' | 'estado' | 'software' | 'baja';

/** One event of the ficha timeline (GET /ambiente-pcs/{id}/ficha) */
export interface EventoPc {
  tipo: TipoEventoPc;
  /** Id in its source table (software: the software id) */
  id: number;
  en: string;
  /** atencion: ticket type · estado: origin (alta, manual, ticket, baja, sistema, migrado) */
  subtipo: string | null;
  titulo: string | null;
  detalle: string | null;
  /** atencion/baja request state, or software state on the PC */
  estado: string | null;
  estado_anterior: EstadoPc | null;
  estado_nuevo: EstadoPc | null;
  por: string | null;
  atencion_id: number | null;
}

export interface FichaPc {
  pc: AmbientePc & { ambiente: { id: number; codigo: string; nombre: string } };
  software: SoftwarePc[];
  linea: { items: EventoPc[]; total: number; pagina: number; por_pagina: number };
  conteos: Record<TipoEventoPc, number>;
}
