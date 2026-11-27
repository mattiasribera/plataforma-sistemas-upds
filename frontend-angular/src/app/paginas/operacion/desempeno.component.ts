import { DecimalPipe } from '@angular/common';
import { CifraDirective } from '../../compartido/cifra.directive';
import { CampoFechaComponent } from '../../compartido/campo-fecha.component';
import { FechaPipe } from '../../compartido/fecha.pipe';
import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { GraficoComponent } from '../../compartido/graficos/grafico.component';
import {
  ConfigCartesiano, GraficoListo, graficoBarras, graficoLineas, opcionesMapaCalor, SerieDatos, altoHorizontal,
} from '../../compartido/graficos/opciones-graficos';
import { varEstado, varTono } from '../../compartido/graficos/tema-graficos';
import { EstadoErrorComponent } from '../../compartido/estado-error.component';
import { EstadoVacioComponent } from '../../compartido/estado-vacio.component';
import { IconoComponent } from '../../compartido/icono.component';
import { KpiComponent } from '../../compartido/kpi.component';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { descargarCsv } from '../../core/exportar';
import { DIAS_CORTOS, DIAS_SEMANA, fechaCorta, fechaNumerica, formatoFecha, MESES, sumarDias } from '../../core/fechas';
import { hoyDesempeno, ultimosDias } from './periodo-desempeno';
import { OperacionService, textoRetraso } from '../../core/operacion.service';
import { CATEGORIAS_FALLA, CategoriaTicket, COLOR_CATEGORIA, TIPOS_TICKET } from '../../core/tickets';
import { CategoriaFalla, EstadoPc, NOMBRE_ROL, Rol, TipoAtencion, TurnoCodigo } from '../../core/modelos';
import { NotificacionesService } from '../../core/notificaciones.service';

/** Lo que devuelve fn_dashboard_operacion */
interface ConteoPcs { total: number; operativa: number; inactiva: number; mantenimiento: number; baja: number }
interface Dashboard {
  kpis: {
    tickets: number; trabajos: number; resueltos: number; en_proceso: number; pendientes: number;
    con_colaboradores: number; horas_resolucion: number | null; tickets_anterior: number;
    reportes: number; tareas_pendientes: number; pendientes_total: number;
    /** Escalated to Soporte (0045; absent on older databases) */
    escaladas?: number;
  };
  por_dia: { dia: string; tickets: number; resueltos: number }[];
  por_tipo: { tipo: TipoAtencion; tickets: number; trabajos: number }[];
  por_lab: { id: number; codigo: string; color: string; tickets: number; pendientes: number; pcs: ConteoPcs }[];
  auxiliares: {
    /** Shift in force today (turnos_programados), 0046 */
    id: string; nombre: string; rol: Rol; turno: TurnoCodigo | null;
    /** Tickets taken part in (registered + collaborated); opening / closing a lab counts 1 (0046) */
    tickets?: number;
    registrados: number; trabajos: number; colaboraciones: number; participaciones: number;
    resueltos: number; pcs_atendidas: number; reportes: number; tareas_hechas: number;
    /** Escalated to Soporte: not counted in `resueltos` */
    escaladas?: number;
  }[];
  pcs: ConteoPcs & { docentes: number };
  top_pcs: { etiqueta: string; lab: string; estado: EstadoPc; tickets: number; ultimo: string }[];
}

/** Lo que devuelve fn_dashboard_uso (solo admin) */
interface UsoLabs {
  totales: { horas_clase: number; horas_cesion: number; horas_evento: number; materias: number; eventos: number };
  materias: { materia: string; horas: number; sesiones: number; docentes: number; cedidas: number; labs: string }[];
  eventos: { titulo: string; tipo: string; horas: number; dias: number; labs: string }[];
  por_lab: { codigo: string; color: string; clase: number; cesion: number; evento: number; materia_top: string | null }[];
  actividades_lab: { codigo: string; color: string; total: number; tipos: { tipo: TipoAtencion; tickets: number }[] }[];
  pedidos: {
    descripcion: string; tipo: TipoAtencion; veces: number; trabajos: number; pendientes: number;
    labs: string | null; solicitantes: string | null; ultimo: string;
  }[];
}

/** Lo que devuelve fn_dashboard_detalle (admin y encargado) */
interface HorasUso { clase: number; cesion: number; evento: number }
interface Detalle {
  uso_por_dia: (HorasUso & { dia: string })[];
  uso_por_dia_semana: (HorasUso & { dia: number })[];
  uso_por_hora: (HorasUso & { hora: number })[];
  carreras: { carrera: string; nombre: string; horas: number; sesiones: number; materias: number; docentes: number }[];
  docentes: { docente: string; horas: number; sesiones: number; materias: string; pedidos: number }[];
  tickets_por_turno: { turno: TurnoCodigo; tickets: number; resueltos: number; horas_resolucion: number | null }[];
  tickets_por_dia_semana: { dia: number; tickets: number; resueltos: number }[];
  resolucion_por_tipo: { tipo: TipoAtencion; horas: number; tickets: number }[];
  cierres: {
    total: number; a_tiempo: number; con_retraso: number; sin_horario: number;
    retraso_promedio: number | null; retraso_maximo: number | null; pcs_baja: number;
    por_dia: { dia: string; a_tiempo: number; con_retraso: number; sin_horario: number }[];
    por_turno: { turno: TurnoCodigo; cierres: number; a_tiempo: number; con_retraso: number; sin_horario: number; retraso_promedio: number | null }[];
    por_auxiliar: {
      nombre: string; cierres: number; a_tiempo: number; con_retraso: number;
      retraso_promedio: number | null; retraso_maximo: number | null; pcs_baja: number;
    }[];
  };
  bajas: { etiqueta: string; lab: string | null; motivo: string | null; por: string | null; en: string }[];
  reactivadas: number;
  objetos: { registrados: number; entregados: number; en_custodia: number; por_lab: { codigo: string; color: string; objetos: number }[] };
}

/** Lo que devuelve fn_dashboard_fallas (fichas de reparación) */
interface Fallas {
  total: number;
  con_ficha: number;
  fallas: { falla: string; categoria: CategoriaFalla; veces: number; pcs: number; labs: string | null }[];
  por_categoria: { categoria: CategoriaFalla; veces: number }[];
  otras: { texto: string; veces: number; ultimo: string; en_lista: boolean }[];
  piezas: { pieza: string; veces: number }[];
  reincidentes: { etiqueta: string; lab: string | null; estado: EstadoPc; veces: number; ultima_falla: string; ultimo: string }[];
  resultados: { activas: number; mantenimiento: number; inactivas: number; bajas: number; reactivadas: number };
}

/** Colores de las series (validados para daltonismo, en claro y oscuro; tokens --serie-N de styles.css) */
const SERIE_1 = 'var(--serie-1)';
const SERIE_2 = 'var(--serie-2)';
const SERIE_3 = 'var(--serie-3)';
/** Estados de un cierre (a tiempo / con retraso / sin horario): mismos tonos que los chips */
const COLOR_A_TIEMPO = varEstado('validado');
const COLOR_RETRASO = varTono('aviso');
/** Cierres viejos, de antes de que se guardara el horario del turno */
const COLOR_SIN_HORARIO = varTono('neutro');

/** "Técnico · Programas", "Atención a docente"… */
const TIPOS: Record<TipoAtencion, string> = Object.fromEntries(
  Object.entries(TIPOS_TICKET).map(([k, v]) => [k, v.texto])) as Record<TipoAtencion, string>;
const TURNOS: Record<TurnoCodigo, string> = { M: 'Mañana', MD: 'Mediodía', T: 'Tarde', N: 'Noche' };
/** Estados de PC: mismos colores que el croquis (son estados, no series) */
const ESTADOS_PC: { clave: EstadoPc; texto: string; clase: string }[] = [
  { clave: 'operativa', texto: 'Activas', clase: 'bg-emerald-500' },
  { clave: 'inactiva', texto: 'Inactivas', clase: 'bg-slate-400' },
  { clave: 'mantenimiento', texto: 'Mantenimiento', clase: 'bg-amber-400' },
  { clave: 'baja', texto: 'De baja', clase: 'bg-rose-500' },
];

/** Secciones del dashboard (una a la vez; la abierta queda en la URL como ?seccion=) */
type Seccion = 'resumen' | 'tickets' | 'auxiliares' | 'pcs' | 'uso';
const SECCIONES: { clave: Seccion; texto: string; icono: string }[] = [
  { clave: 'resumen', texto: 'Resumen', icono: 'panel' },
  { clave: 'tickets', texto: 'Tickets', icono: 'registros' },
  { clave: 'auxiliares', texto: 'Auxiliares y turnos', icono: 'usuarios' },
  { clave: 'pcs', texto: 'PCs y fallas', icono: 'equipo' },
  { clave: 'uso', texto: 'Uso de laboratorios', icono: 'laboratorio' },
];
/** Rango máximo de una consulta entre fechas (días, ambos incluidos); el backend acepta lo mismo */
export const MAXIMO_DIAS = 366;

/** Días entre dos fechas ISO, ambas incluidas */
function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(hasta) - Date.parse(desde)) / 86_400_000) + 1;
}

/** Primer y último día de un mes "AAAA-MM" */
function rangoMes(mes: string): { desde: string; hasta: string } {
  const [a, m] = mes.split('-').map(Number);
  const ultimo = new Date(a, m, 0).getDate();
  return { desde: `${mes}-01`, hasta: `${mes}-${String(ultimo).padStart(2, '0')}` };
}

/**
 * Dashboard de desempeño (admin y encargado): qué se hizo en un mes o entre dos
 * fechas (hasta MAXIMO_DIAS), quién
 * hizo más tickets, en qué laboratorios y el estado de las PCs. Todo sale de
 * una sola función SQL (fn_dashboard_operacion), servida por la API.
 */
@Component({
  selector: 'app-desempeno',
  imports: [CifraDirective, CampoFechaComponent, EstadoErrorComponent, EstadoVacioComponent, FormsModule, RouterLink, IconoComponent, FechaPipe, DecimalPipe, GraficoComponent, KpiComponent],
  template: `
    <header class="mb-4">
      <div class="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 class="text-2xl font-bold">Desempeño</h1>
          <p class="mt-0.5 text-sm text-slate-600">{{ textoPeriodo() }}</p>
        </div>
        <div class="flex flex-wrap items-end gap-2">
          <button class="btn-secundario btn-sm" (click)="exportar()" [disabled]="!datos()"><app-icono nombre="descargar" [tamano]="14" /> Exportar</button>
          <a class="btn-secundario btn-sm" routerLink="/competencia"><app-icono nombre="trofeo" [tamano]="14" /> Competencia</a>
          <a class="btn-secundario btn-sm" routerLink="/dashboard-laboratorios"><app-icono nombre="laboratorio" [tamano]="14" /> Por laboratorio y turno</a>
        </div>
      </div>

      <!-- PERIODO: un mes o un rango de fechas -->
      <div class="tarjeta mt-3 flex flex-wrap items-end gap-2 p-3">
        <div class="flex rounded-lg border border-slate-300 bg-superficie p-0.5 text-sm" role="group" aria-label="Tipo de periodo">
          <button type="button" class="toque min-h-9 rounded-md px-3 py-1.5" [class]="modo() === 'mes' ? 'bg-acento text-white' : 'text-texto-2'"
                  [attr.aria-pressed]="modo() === 'mes'" (click)="usarMes()">Por mes</button>
          <button type="button" class="toque min-h-9 rounded-md px-3 py-1.5" [class]="modo() === 'rango' ? 'bg-acento text-white' : 'text-texto-2'"
                  [attr.aria-pressed]="modo() === 'rango'" (click)="usarRango()">Entre fechas</button>
        </div>
        @if (modo() === 'mes') {
          <div class="flex items-end gap-1">
            <button type="button" class="btn-secundario btn-sm min-h-11" (click)="moverMes(-1)" aria-label="Mes anterior"><app-icono nombre="anterior" [tamano]="16" /></button>
            <app-campo-fecha inputId="de-mes" modo="mes" etiqueta="Mes" class="w-44" [permitirBorrar]="false" [max]="mesActual"
                             [valor]="mes()" (valorChange)="$event && cambiarMes($event)" />
            <button type="button" class="btn-secundario btn-sm min-h-11" (click)="moverMes(1)" [disabled]="mes() >= mesActual" aria-label="Mes siguiente"><app-icono nombre="siguiente" [tamano]="16" /></button>
          </div>
          <button type="button" class="btn-fantasma btn-sm" (click)="cambiarMes(mesActual)" [disabled]="mes() === mesActual">Este mes</button>
        } @else {
          <div>
            <label class="etiqueta" for="de-desde">Desde</label>
            <app-campo-fecha inputId="de-desde" class="w-44" [permitirBorrar]="false" [max]="hasta() || hoy"
                             [valor]="desde() || null" (valorChange)="desde.set($event ?? '')" />
          </div>
          <div>
            <label class="etiqueta" for="de-hasta">Hasta</label>
            <app-campo-fecha inputId="de-hasta" class="w-44" [permitirBorrar]="false" [min]="desde() || null" [max]="hoy"
                             [valor]="hasta() || null" (valorChange)="hasta.set($event ?? '')" />
          </div>
          <div class="flex flex-wrap gap-1">
            @for (a of atajos; track a.dias) {
              <button type="button" class="btn-fantasma btn-sm" (click)="aplicarAtajo(a.dias)">{{ a.texto }}</button>
            }
          </div>
          <button type="button" class="btn-primario btn-sm min-h-11" (click)="cargar()" [disabled]="!!errorRango() || cargando()">Ver</button>
          @if (errorRango()) { <p class="w-full text-xs text-critico-texto" role="alert">{{ errorRango() }}</p> }
        }
        @if (cargando()) { <span class="ml-auto self-center text-xs text-slate-600">Cargando…</span> }
      </div>

      <!-- SECCIONES: una a la vez, guardada en la URL (?seccion=pcs) -->
      <nav class="sticky top-0 z-20 -mx-4 mt-3 flex gap-1.5 overflow-x-auto bg-fondo px-4 py-2 sm:mx-0 sm:px-0" aria-label="Secciones del desempeño">
        @for (s of secciones; track s.clave) {
          <button type="button" class="toque flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm font-medium transition"
                  [class]="seccion() === s.clave ? 'border-acento bg-acento text-white' : 'border-borde-fuerte bg-superficie text-texto-2 hover:border-acento'"
                  [attr.aria-current]="seccion() === s.clave ? 'page' : null" (click)="irA(s.clave)">
            <app-icono [nombre]="s.icono" [tamano]="15" /> {{ s.texto }}
          </button>
        }
      </nav>
    </header>

    @if (datos(); as d) {
      <div class="transition-opacity" [class.opacity-60]="cargando()" [attr.aria-busy]="cargando()">
      @switch (seccion()) {
        @case ('resumen') {
      <!-- RESUMEN: lo más importante de cada área; cada indicador abre su sección -->
      <h2 class="mb-1 text-lg font-semibold text-slate-800">Indicadores del periodo</h2>
      <p class="mb-3 text-sm text-slate-600">Toca un indicador para ver su detalle.</p>
      <!-- INDICADORES -->
      <div class="mb-3 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <button type="button" class="tarjeta p-4 text-left transition hover:border-acento" (click)="irA('tickets')">
          <app-kpi etiqueta="Tickets del periodo" [valor]="d.kpis.tickets" [delta]="variacion()" [enlace]="true"
                   [nota]="'Periodo anterior: ' + d.kpis.tickets_anterior" />
        </button>
        <button type="button" class="tarjeta p-4 text-left transition hover:border-acento" (click)="irA('tickets')">
          <app-kpi etiqueta="Trabajos registrados" [valor]="d.kpis.trabajos" [enlace]="true" [nota]="d.kpis.con_colaboradores + ' hechos en equipo'" />
        </button>
        <button type="button" class="tarjeta p-4 text-left transition hover:border-acento" (click)="irA('tickets')">
          <app-kpi etiqueta="Resueltos" [valor]="pctResueltos()" unidad="%" [enlace]="true" [nota]="d.kpis.resueltos + ' de ' + d.kpis.tickets">
            <span class="mt-2 block h-1.5 overflow-hidden rounded-full bg-slate-200" role="meter" aria-label="Tickets resueltos"
                  [attr.aria-valuenow]="pctResueltos()" aria-valuemin="0" aria-valuemax="100">
              <span class="block h-full rounded-full bg-emerald-600" [style.width.%]="pctResueltos()"></span>
            </span>
          </app-kpi>
        </button>
        <button type="button" class="tarjeta p-4 text-left transition hover:border-acento" (click)="irA('tickets')">
          <app-kpi etiqueta="Pendiente ahora" [valor]="d.kpis.pendientes_total" [alerta]="d.kpis.pendientes_total > 0" [enlace]="true"
                   [nota]="'tickets · ' + d.kpis.tareas_pendientes + ' tareas de turno'" />
        </button>
        <button type="button" class="tarjeta p-4 text-left transition hover:border-acento" (click)="irA('tickets')">
          <app-kpi etiqueta="Tiempo para resolver" [valor]="d.kpis.horas_resolucion ?? '—'" [unidad]="d.kpis.horas_resolucion !== null ? ' h' : ''"
                   [enlace]="true" nota="promedio (tickets resueltos después)" />
        </button>
        <button type="button" class="tarjeta p-4 text-left transition hover:border-acento" (click)="irA('pcs')">
          <app-kpi etiqueta="PCs activas" [valor]="d.pcs.operativa" [unidad]="'/' + d.pcs.total" [enlace]="true"
                   [nota]="d.pcs.mantenimiento + ' en mant. · ' + d.pcs.baja + ' de baja'" />
        </button>
      </div>
      <div class="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        @for (k of resumenExtra(); track k.titulo) {
          <button type="button" class="tarjeta p-4 text-left transition hover:border-acento" (click)="irA(k.seccion)">
            <app-kpi [etiqueta]="k.titulo" [valor]="k.valor" [nota]="k.nota" [alerta]="!!k.alerta" [enlace]="true" />
          </button>
        }
      </div>
      <!-- TICKETS POR DÍA -->
      <app-grafico class="mb-4" titulo="Tickets por día" [alto]="240" [opciones]="gTicketsDia().opciones" [datosTabla]="gTicketsDia().tabla"
                   [subtitulo]="d.kpis.tickets + ' tickets en ' + diasConTrabajo() + ' días con actividad; la línea punteada son los que ya se resolvieron'" />
        }

        @case ('tickets') {
      <!-- TICKETS POR DÍA -->
      <app-grafico class="mb-4" titulo="Tickets por día" [alto]="240" [opciones]="gTicketsDia().opciones" [datosTabla]="gTicketsDia().tabla"
                   [subtitulo]="d.kpis.tickets + ' tickets en ' + diasConTrabajo() + ' días con actividad; la línea punteada son los que ya se resolvieron'" />

      <!-- MAPA DE CALOR: semanas × días (derivado de por_dia; el backend no cruza día × turno) -->
      <app-grafico class="mb-4" titulo="Tickets por semana y día" subtitulo="Cada celda es un día del periodo; cuanto más intenso, más tickets"
                   [opciones]="mapaTickets().opciones" [datosTabla]="mapaTickets().tabla" [alto]="230"
                   textoVacio="Sin tickets en este periodo" />

      <div class="mb-4">
        <!-- POR TIPO -->
        <section class="tarjeta p-4">
          <h2 class="font-semibold">Qué se hizo</h2>
          <p class="mb-2 text-xs text-slate-600">Tickets por categoría y tipo de trabajo</p>
          <div class="mb-3 flex flex-wrap gap-1.5">
            @for (c of porCategoria(); track c.texto) {
              <span class="chip" [class]="c.clase">{{ c.texto }} · <b class="tabular-nums">{{ c.tickets }}</b></span>
            }
          </div>
          <app-grafico [tarjeta]="false" titulo="Tickets por tipo de trabajo" [opciones]="gPorTipo().opciones" [datosTabla]="gPorTipo().tabla"
                       [alto]="alto(gPorTipo())" textoVacio="Sin tickets en este periodo" />
        </section>
      </div>

      @if (detalle(); as x) {
        <div class="mb-4 grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
          <app-grafico titulo="Tickets por turno" subtitulo="Según la hora en que se registraron y el horario de cada turno"
                       [opciones]="gTicketsTurno().opciones" [datosTabla]="gTicketsTurno().tabla" [alto]="220" />
          <app-grafico titulo="Tickets por día de la semana" subtitulo="Qué días hay más trabajo"
                       [opciones]="gTicketsSemana().opciones" [datosTabla]="gTicketsSemana().tabla" [alto]="220" />
        </div>

        <section class="tarjeta mb-4 p-4">
          <h2 class="font-semibold">Tiempo para resolver, por tipo de ticket</h2>
          <p class="mb-3 text-xs text-slate-600">Promedio en horas, solo tickets que se resolvieron después de registrarlos</p>
          <app-grafico [tarjeta]="false" titulo="Promedio por tipo" [opciones]="gResolucion().opciones" [datosTabla]="gResolucion().tabla"
                       [alto]="alto(gResolucion())" textoVacio="Aún no hay tickets resueltos con tiempo medible en este periodo" />
          <p class="mt-3 text-xs text-slate-600">
            Por turno:
            @for (t of x.tickets_por_turno; track t.turno; let ultimo = $last) {
              <b class="text-slate-700">{{ turnos[t.turno] }}</b> {{ t.horas_resolucion !== null ? (t.horas_resolucion | number: '1.0-1') + ' h' : '—' }}{{ ultimo ? '' : ' · ' }}
            }
          </p>
        </section>
      }

      <!-- PCs CON MÁS TICKETS -->
      <section>
        <h2 class="mb-2 font-semibold">PCs con más tickets</h2>
        <div class="tarjeta overflow-x-auto">
          <table class="tabla tabla-apilada">
            <thead><tr><th>PC</th><th>Laboratorio</th><th>Estado</th><th class="text-right">Tickets</th><th>Último</th></tr></thead>
            <tbody>
              @for (p of d.top_pcs; track p.etiqueta) {
                <tr>
                  <td class="font-mono text-sm font-semibold">{{ p.etiqueta }}</td>
                  <td data-etiqueta="Laboratorio">{{ p.lab }}</td>
                  <td data-etiqueta="Estado"><span class="inline-flex items-center gap-1.5 text-sm"><span class="h-2.5 w-2.5 rounded-sm" [class]="claseEstado(p.estado)"></span>{{ textoEstado(p.estado) }}</span></td>
                  <td class="md:text-right font-semibold tabular-nums" data-etiqueta="Tickets">{{ p.tickets }}</td>
                  <td class="text-sm text-slate-600" data-etiqueta="Último">{{ p.ultimo | fecha: 'fechaHora' }}</td>
                </tr>
              } @empty {
                <tr><td colspan="5" class="py-6 text-center text-sm text-slate-600">Ninguna PC tuvo tickets en este periodo.</td></tr>
              }
            </tbody>
          </table>
        </div>
      </section>
        }

        @case ('auxiliares') {
      <div class="mb-4">
        <!-- RANKING DE AUXILIARES -->
        <app-grafico titulo="Ranking de auxiliares" subtitulo="Tickets en los que participó cada uno (registró o colaboró). Abrir o cerrar un laboratorio cuenta como 1 ticket"
                     [opciones]="gRanking().opciones" [datosTabla]="gRanking().tabla" [alto]="alto(gRanking())" textoVacio="Ningún auxiliar participó en tickets en este periodo" />
      </div>

      <!-- DETALLE POR AUXILIAR -->
      <section class="mb-4">
        <h2 class="mb-2 font-semibold">Detalle por auxiliar</h2>
        <div class="tarjeta overflow-x-auto">
          <table class="tabla tabla-apilada">
            <thead>
              <tr>
                <th>Auxiliar</th><th>Turno</th><th class="text-right">Tickets</th><th class="text-right">Registró</th>
                <th class="text-right">Trabajos</th><th class="text-right">Colaboró</th><th class="text-right">Resolvió</th><th class="text-right">A Soporte</th>
                <th class="text-right">PCs</th><th class="text-right">Reportes</th><th class="text-right">Tareas hechas</th>
              </tr>
            </thead>
            <tbody>
              @for (a of d.auxiliares; track a.id) {
                <tr>
                  <td class="font-medium">{{ a.nombre }}</td>
                  <td class="text-sm text-slate-600" data-etiqueta="Turno">{{ a.turno ? turnos[a.turno] : '—' }}@if (a.rol === 'encargado') { <span class="chip ml-1 bg-acento-suave text-acento-texto">{{ nombreRol.encargado }}</span> }</td>
                  <td class="md:text-right font-semibold tabular-nums" data-etiqueta="Tickets">{{ ticketsDe(a) }}</td>
                  <td class="md:text-right tabular-nums" data-etiqueta="Registró">{{ a.registrados }}</td>
                  <td class="md:text-right tabular-nums" data-etiqueta="Trabajos">{{ a.trabajos }}</td>
                  <td class="md:text-right tabular-nums" data-etiqueta="Colaboró">{{ a.colaboraciones }}</td>
                  <td class="md:text-right tabular-nums" data-etiqueta="Resolvió">{{ a.resueltos }}</td>
                  <td class="md:text-right tabular-nums" data-etiqueta="A Soporte">{{ a.escaladas ?? 0 }}</td>
                  <td class="md:text-right tabular-nums" data-etiqueta="PCs">{{ a.pcs_atendidas }}</td>
                  <td class="md:text-right tabular-nums" data-etiqueta="Reportes">{{ a.reportes }}</td>
                  <td class="md:text-right tabular-nums" data-etiqueta="Tareas hechas">{{ a.tareas_hechas }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <p class="mt-1 text-xs text-slate-600">Abrir o cerrar un laboratorio cuenta como 1 ticket aunque se registre por PC; otro trabajo en 20 PCs cuenta como 20 tickets y 1 trabajo. El turno es el vigente hoy. "Colaboró" son tickets que registró otro. "A Soporte" son tickets escalados a Soporte: no cuentan en "Resolvió".</p>
      </section>
      @if (detalle(); as x) {
        <!-- CIERRES DE TURNO -->
        <div class="mt-8 mb-4 border-t border-slate-200 pt-6">
          <h2 class="flex items-center gap-2 text-xl font-bold"><app-icono nombre="hora" [tamano]="20" /> Cierres de turno</h2>
          <p class="mt-0.5 text-sm text-slate-600">Cuántos turnos se cerraron, quién cerró tarde y cuánto, y las PCs dadas de baja en los cierres.</p>
        </div>
        <div class="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          <div class="tarjeta p-4">
            <p class="text-[13px] font-medium text-slate-600">Cierres del periodo</p>
            <p class="text-3xl font-bold tabular-nums" [appCifra]="x.cierres.total"></p>
            <p class="text-xs text-slate-600">{{ x.cierres.sin_horario }} sin horario registrado</p>
          </div>
          <div class="tarjeta p-4">
            <p class="text-[13px] font-medium text-slate-600">A tiempo</p>
            <p class="text-3xl font-bold tabular-nums"><span [appCifra]="pctATiempo()"></span><span class="text-lg">%</span></p>
            <p class="text-xs text-slate-600">{{ x.cierres.a_tiempo }} de {{ x.cierres.a_tiempo + x.cierres.con_retraso }} con horario</p>
          </div>
          <div class="tarjeta p-4">
            <p class="text-[13px] font-medium text-slate-600">Con retraso</p>
            <p class="text-3xl font-bold tabular-nums" [class.text-atencion-texto]="x.cierres.con_retraso > 0">{{ x.cierres.con_retraso }}</p>
            <p class="text-[13px] font-medium text-slate-600">cierres después de la hora de fin</p>
          </div>
          <div class="tarjeta p-4">
            <p class="text-[13px] font-medium text-slate-600">Retraso promedio</p>
            <p class="text-3xl font-bold tabular-nums">{{ x.cierres.retraso_promedio !== null ? retraso(x.cierres.retraso_promedio) : '—' }}</p>
            <p class="text-xs text-slate-600">máximo: {{ x.cierres.retraso_maximo ? retraso(x.cierres.retraso_maximo) : '—' }}</p>
          </div>
          <div class="tarjeta p-4">
            <p class="text-[13px] font-medium text-slate-600">PCs dadas de baja</p>
            <p class="text-3xl font-bold tabular-nums" [class.text-rose-700]="x.bajas.length > 0">{{ x.bajas.length }}</p>
            <p class="text-xs text-slate-600">{{ x.reactivadas }} reactivadas en este periodo</p>
          </div>
        </div>

        <div class="mb-4 grid gap-4 xl:grid-cols-[1.4fr_1fr] [&>*]:min-w-0">
          <app-grafico titulo="Cierres por día" subtitulo='A tiempo y con retraso ("sin horario": cierres de antes de registrar los horarios de turno)'
                       [opciones]="gCierresDia().opciones" [datosTabla]="gCierresDia().tabla" [alto]="220" />
          <app-grafico titulo="Cierres por turno" subtitulo="Cierres de cada turno; el retraso promedio está en el detalle"
                       [opciones]="gCierresTurno().opciones" [datosTabla]="gCierresTurno().tabla" [alto]="alto(gCierresTurno(), 160)" />
        </div>

        <section class="mb-4">
          <h3 class="mb-2 font-semibold">Cierres por auxiliar</h3>
          <div class="tarjeta overflow-x-auto">
            <table class="tabla tabla-apilada">
              <thead>
                <tr><th>Quién cerró</th><th class="text-right">Cierres</th><th class="text-right">A tiempo</th><th class="text-right">Con retraso</th>
                    <th class="text-right">Retraso prom.</th><th class="text-right">Retraso máx.</th><th class="text-right">PCs de baja</th></tr>
              </thead>
              <tbody>
                @for (a of x.cierres.por_auxiliar; track a.nombre) {
                  <tr>
                    <td class="font-medium">{{ a.nombre }}</td>
                    <td class="md:text-right font-semibold tabular-nums" data-etiqueta="Cierres">{{ a.cierres }}</td>
                    <td class="md:text-right tabular-nums" data-etiqueta="A tiempo">{{ a.a_tiempo }}</td>
                    <td class="md:text-right tabular-nums" [class.text-atencion-texto]="a.con_retraso > 0" data-etiqueta="Con retraso">{{ a.con_retraso }}</td>
                    <td class="md:text-right tabular-nums" data-etiqueta="Retraso prom.">{{ a.retraso_promedio ? retraso(a.retraso_promedio) : '—' }}</td>
                    <td class="md:text-right tabular-nums" data-etiqueta="Retraso máx.">{{ a.retraso_maximo ? retraso(a.retraso_maximo) : '—' }}</td>
                    <td class="md:text-right tabular-nums" [class.text-rose-700]="a.pcs_baja > 0" data-etiqueta="PCs de baja">{{ a.pcs_baja }}</td>
                  </tr>
                } @empty {
                  <tr><td colspan="7" class="py-6 text-center text-sm text-slate-600">No hubo cierres de turno en este periodo.</td></tr>
                }
              </tbody>
            </table>
          </div>
        </section>

        <!-- OBJETOS PERDIDOS -->
        <section class="tarjeta mb-4 p-4">
          <h3 class="flex items-center gap-2 font-semibold"><app-icono nombre="objeto" [tamano]="17" /> Objetos perdidos</h3>
          <p class="mb-3 text-xs text-slate-600">
            <b class="text-slate-700">{{ x.objetos.registrados }}</b> encontrados en este periodo ·
            <b class="text-slate-700">{{ x.objetos.entregados }}</b> entregados ·
            <b class="text-slate-700">{{ x.objetos.en_custodia }}</b> en custodia ahora
          </p>
          <app-grafico [tarjeta]="false" titulo="Objetos encontrados por laboratorio" [opciones]="gObjetos().opciones" [datosTabla]="gObjetos().tabla"
                       [alto]="alto(gObjetos())" textoVacio="No se registraron objetos en este periodo" />
        </section>
      }
        }

        @case ('pcs') {
      <!-- PCs POR LABORATORIO -->
      <app-grafico class="mb-4" titulo="Laboratorios: PCs y tickets" [subtitulo]="d.pcs.total + ' PCs en total (' + d.pcs.docentes + ' de docente). Estado de las PCs; los tickets están en el detalle'"
                   [opciones]="gPcsLab().opciones" [datosTabla]="gPcsLab().tabla" [alto]="alto(gPcsLab())" textoVacio="No hay PCs cargadas en los laboratorios" />
      @if (detalle(); as x) {
        <!-- PCs DADAS DE BAJA -->
        <section class="mb-4">
          <h3 class="mb-2 font-semibold">PCs dadas de baja en este periodo</h3>
          <div class="tarjeta overflow-x-auto">
            <table class="tabla tabla-apilada">
              <thead><tr><th>PC</th><th>Laboratorio</th><th>Motivo</th><th>Quién</th><th>Cuándo</th></tr></thead>
              <tbody>
                @for (b of x.bajas; track b.etiqueta + b.en) {
                  <tr>
                    <td class="font-mono text-sm font-semibold">{{ b.etiqueta }}</td>
                    <td data-etiqueta="Laboratorio">{{ b.lab ?? '—' }}</td>
                    <td class="max-w-72 text-sm" data-etiqueta="Motivo">{{ b.motivo || '—' }}</td>
                    <td class="text-sm" data-etiqueta="Quién">{{ b.por ?? '—' }}</td>
                    <td class="text-sm whitespace-nowrap text-slate-600" data-etiqueta="Cuándo">{{ b.en | fecha: 'fechaHora' }}</td>
                  </tr>
                } @empty {
                  <tr><td colspan="5" class="py-6 text-center text-sm text-slate-600">Ninguna PC se dio de baja en este periodo.</td></tr>
                }
              </tbody>
            </table>
          </div>
        </section>

        <!-- FALLAS DE PCs (fichas de reparación) -->
        @if (fallas(); as fx) {
          <div class="mt-8 mb-4 border-t border-slate-200 pt-6">
            <h2 class="flex items-center gap-2 text-xl font-bold"><app-icono nombre="mantenimiento" [tamano]="20" /> Fallas de PCs</h2>
            <p class="mt-0.5 text-sm text-slate-600">Qué falla más, qué PCs se reparan una y otra vez y qué piezas se cambian (de las fichas de reparación del periodo).</p>
          </div>
          <div class="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            <div class="tarjeta p-4">
              <p class="text-[13px] font-medium text-slate-600">Correctivos del periodo</p>
              <p class="text-3xl font-bold tabular-nums">{{ fx.total }}</p>
              <p class="text-xs text-slate-600">{{ fx.con_ficha }} con ficha de fallas</p>
            </div>
            <div class="tarjeta p-4">
              <p class="text-[13px] font-medium text-slate-600">Quedaron activas</p>
              <p class="text-3xl font-bold tabular-nums text-ok-texto">{{ fx.resultados.activas }}</p>
              <p class="text-xs text-slate-600">{{ fx.resultados.reactivadas }} venían de baja</p>
            </div>
            <div class="tarjeta p-4">
              <p class="text-[13px] font-medium text-slate-600">Siguen en mantenimiento</p>
              <p class="text-3xl font-bold tabular-nums" [class.text-atencion-texto]="fx.resultados.mantenimiento > 0">{{ fx.resultados.mantenimiento }}</p>
              <p class="text-xs text-slate-600">{{ fx.resultados.inactivas }} quedaron inactivas</p>
            </div>
            <div class="tarjeta p-4">
              <p class="text-[13px] font-medium text-slate-600">Dadas de baja</p>
              <p class="text-3xl font-bold tabular-nums" [class.text-rose-700]="fx.resultados.bajas > 0">{{ fx.resultados.bajas }}</p>
              <p class="text-[13px] font-medium text-slate-600">desde una ficha</p>
            </div>
            <div class="tarjeta p-4">
              <p class="text-[13px] font-medium text-slate-600">PCs reincidentes</p>
              <p class="text-3xl font-bold tabular-nums" [class.text-atencion-texto]="fx.reincidentes.length > 0">{{ fx.reincidentes.length }}</p>
              <p class="text-[13px] font-medium text-slate-600">reparadas 2 o más veces</p>
            </div>
          </div>

          <div class="mb-4 grid gap-4 xl:grid-cols-[1.4fr_1fr] [&>*]:min-w-0">
            <section class="tarjeta p-4">
              <h3 class="font-semibold">Fallas más repetidas</h3>
              <p class="mb-2 text-xs text-slate-600">Veces que se marcó cada falla en una ficha</p>
              <div class="mb-3 flex flex-wrap gap-1.5">
                @for (c of fx.por_categoria; track c.categoria) {
                  <span class="chip bg-slate-100 text-slate-700">{{ textoCategoriaFalla(c.categoria) }} · <b class="tabular-nums">{{ c.veces }}</b></span>
                }
              </div>
              <app-grafico [tarjeta]="false" titulo="Veces por falla" [opciones]="gFallas().opciones" [datosTabla]="gFallas().tabla"
                           [alto]="alto(gFallas())" textoVacio="Aún no hay fichas de reparación en este periodo" />
            </section>

            <app-grafico titulo="Piezas más cambiadas" subtitulo="Para saber qué repuestos conviene tener" [opciones]="gPiezas().opciones"
                         [datosTabla]="gPiezas().tabla" [alto]="alto(gPiezas())" textoVacio="No se registraron piezas cambiadas en este periodo" />
          </div>

          <div class="mb-4 grid gap-4 xl:grid-cols-2 [&>*]:min-w-0">
            <section>
              <h3 class="mb-2 font-semibold">PCs reincidentes</h3>
              <div class="tarjeta overflow-x-auto">
                <table class="tabla tabla-apilada">
                  <thead><tr><th>PC</th><th>Lab.</th><th>Estado</th><th class="text-right">Reparaciones</th><th>Última falla</th></tr></thead>
                  <tbody>
                    @for (r of fx.reincidentes; track r.etiqueta) {
                      <tr>
                        <td class="font-mono text-sm font-semibold">{{ r.etiqueta }}</td>
                        <td data-etiqueta="Lab.">{{ r.lab ?? '—' }}</td>
                        <td data-etiqueta="Estado"><span class="inline-flex items-center gap-1.5 text-sm"><span class="h-2.5 w-2.5 rounded-sm" [class]="claseEstado(r.estado)"></span>{{ textoEstado(r.estado) }}</span></td>
                        <td class="md:text-right font-semibold tabular-nums" data-etiqueta="Reparaciones">{{ r.veces }}</td>
                        <td class="max-w-56 truncate text-sm" [title]="r.ultima_falla" data-etiqueta="Última falla">{{ r.ultima_falla }}</td>
                      </tr>
                    } @empty {
                      <tr><td colspan="5" class="py-6 text-center text-sm text-slate-600">Ninguna PC se reparó más de una vez en este periodo.</td></tr>
                    }
                  </tbody>
                </table>
              </div>
            </section>
            <section>
              <h3 class="mb-2 font-semibold">"Otras" fallas más escritas</h3>
              <div class="tarjeta overflow-x-auto">
                <table class="tabla tabla-apilada">
                  <thead><tr><th>Falla escrita</th><th class="text-right">Veces</th><th>Agregar a la lista</th></tr></thead>
                  <tbody>
                    @for (o of fx.otras; track o.texto) {
                      <tr>
                        <td class="max-w-56 truncate text-sm" [title]="o.texto">{{ o.texto }}</td>
                        <td class="md:text-right font-semibold tabular-nums" data-etiqueta="Veces">{{ o.veces }}</td>
                        <td data-etiqueta="Agregar a la lista">
                          @if (o.en_lista || agregadas().has(o.texto.toLowerCase())) {
                            <span class="chip bg-emerald-100 text-ok-texto">Ya está en la lista</span>
                          } @else {
                            <span class="flex items-center gap-1">
                              <select #grupo class="campo !w-28 !py-0.5 text-xs" aria-label="Grupo">
                                @for (c of categoriasFalla; track c.valor) { <option [value]="c.valor" [selected]="c.valor === 'otro'">{{ c.texto }}</option> }
                              </select>
                              <button class="btn-secundario btn-sm" (click)="agregarOtra(o.texto, $any(grupo.value))"><app-icono nombre="agregar" [tamano]="13" /> Agregar</button>
                            </span>
                          }
                        </td>
                      </tr>
                    } @empty {
                      <tr><td colspan="3" class="py-6 text-center text-sm text-slate-600">Nadie usó "Otra" en este periodo.</td></tr>
                    }
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        }
      }
        }

        @case ('uso') {
    @if (uso(); as u) {
      <div class="mb-4">
        <h2 class="flex items-center gap-2 text-xl font-bold"><app-icono nombre="laboratorio" [tamano]="20" /> Uso de laboratorios</h2>
        <p class="mt-0.5 text-sm text-slate-600">Qué materias, carreras, docentes y eventos ocupan más los laboratorios, en qué días y horas, y qué piden más a los auxiliares en el periodo.</p>
      </div>

      <div class="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <div class="tarjeta p-4">
          <p class="text-[13px] font-medium text-slate-600">Horas de clase</p>
          <p class="text-3xl font-bold tabular-nums">{{ u.totales.horas_clase | number: '1.0-0' }}<span class="text-lg"> h</span></p>
          <p class="text-xs text-slate-600">{{ u.totales.materias }} materias distintas</p>
        </div>
        <div class="tarjeta p-4">
          <p class="text-[13px] font-medium text-slate-600">Horas cedidas</p>
          <p class="text-3xl font-bold tabular-nums">{{ u.totales.horas_cesion | number: '1.0-0' }}<span class="text-lg"> h</span></p>
          <p class="text-[13px] font-medium text-slate-600">laboratorio prestado a otro docente</p>
        </div>
        <div class="tarjeta p-4">
          <p class="text-[13px] font-medium text-slate-600">Horas de eventos</p>
          <p class="text-3xl font-bold tabular-nums">{{ u.totales.horas_evento | number: '1.0-0' }}<span class="text-lg"> h</span></p>
          <p class="text-xs text-slate-600">{{ u.totales.eventos }} eventos y defensas</p>
        </div>
        <div class="tarjeta p-4">
          <p class="text-[13px] font-medium text-slate-600">Laboratorio más usado</p>
          <p class="text-3xl font-bold">{{ labMasUsado()?.codigo ?? '—' }}</p>
          <p class="text-xs text-slate-600">{{ labMasUsado() ? (totalLab(labMasUsado()!) | number: '1.0-0') + ' h en el periodo' : 'Sin uso' }}</p>
        </div>
      </div>

      @if (detalle(); as x) {
        <app-grafico class="mb-4" titulo="Horas de uso por día" subtitulo="Horas de laboratorio ocupadas cada día, por clases, cedidas (punteada) y eventos"
                     [opciones]="gUsoDia().opciones" [datosTabla]="gUsoDia().tabla" [alto]="240" />
        <div class="mb-4 grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
          <app-grafico titulo="Uso por día de la semana" subtitulo="Horas en todo el periodo"
                       [opciones]="gUsoSemana().opciones" [datosTabla]="gUsoSemana().tabla" [alto]="220" />
          <app-grafico titulo="Horas pico" subtitulo="Horas de laboratorio usadas en cada franja del día (todo el periodo)"
                       [opciones]="gHorasPico().opciones" [datosTabla]="gHorasPico().tabla" [alto]="220" />
        </div>
      }

      <div class="mb-4 grid gap-4 xl:grid-cols-[1.4fr_1fr] [&>*]:min-w-0">
        <!-- MATERIAS -->
        <app-grafico titulo="Materias que más ocupan los laboratorios" subtitulo="Horas en laboratorio. En una cesión cuenta la materia de quien viene."
                     [opciones]="gMaterias().opciones" [datosTabla]="gMaterias().tabla" [alto]="alto(gMaterias())" textoVacio="Sin clases en este periodo" />
        <!-- EVENTOS -->
        <app-grafico titulo="Eventos y defensas" subtitulo="Los que más horas ocuparon laboratorios"
                     [opciones]="gEventos().opciones" [datosTabla]="gEventos().tabla" [alto]="alto(gEventos())" textoVacio="Sin eventos en este periodo" />
      </div>

      @if (detalle(); as x) {
        <div class="mb-4 grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
          <!-- CARRERAS -->
          <app-grafico titulo="Carreras que más usan los laboratorios" subtitulo="Horas de clase y cedidas"
                       [opciones]="gCarreras().opciones" [datosTabla]="gCarreras().tabla" [alto]="alto(gCarreras())" textoVacio="Sin clases en este periodo" />
          <!-- DOCENTES -->
          <app-grafico titulo="Docentes que más usan los laboratorios" subtitulo="Horas de clase y cedidas, y pedidos que hicieron a los auxiliares"
                       [opciones]="gDocentes().opciones" [datosTabla]="gDocentes().tabla" [alto]="alto(gDocentes())" textoVacio="Sin clases en este periodo" />
        </div>
      }

      <!-- HORAS POR LABORATORIO -->
      <app-grafico class="mb-4" titulo="Horas de uso por laboratorio" subtitulo="Clases, cedidas y eventos; la materia que más lo ocupa está en el detalle"
                   [opciones]="gHorasLab().opciones" [datosTabla]="gHorasLab().tabla" [alto]="alto(gHorasLab())" textoVacio="Sin uso de laboratorios en este periodo" />

      <div class="mb-4 grid gap-4 xl:grid-cols-[1fr_1.4fr] [&>*]:min-w-0">
        <!-- ACTIVIDADES DE AUXILIARES POR LAB -->
        <section class="tarjeta p-4">
          <h3 class="font-semibold">Qué hacen los auxiliares en cada laboratorio</h3>
          <p class="mb-3 text-xs text-slate-600">Tickets del periodo por tipo, del laboratorio con más trabajo al de menos</p>
          <div class="space-y-3">
            @for (l of u.actividades_lab; track l.codigo) {
              <div>
                <div class="mb-1 flex items-center justify-between text-sm">
                  <span class="flex items-center gap-1.5 font-semibold"><span class="h-3 w-1 rounded-full" [style.background]="l.color"></span>{{ l.codigo }}</span>
                  <span class="text-xs text-slate-600 tabular-nums"><b class="text-slate-700">{{ l.total }}</b> tickets</span>
                </div>
                <div class="flex flex-wrap gap-1">
                  @for (t of l.tipos; track t.tipo; let primero = $first) {
                    <span class="chip" [class]="primero ? 'bg-marca-100 font-semibold text-marca-700' : 'bg-slate-100 text-slate-600'">{{ tipos[t.tipo] }} · {{ t.tickets }}</span>
                  }
                </div>
              </div>
            } @empty {
              <p class="py-6 text-center text-sm text-slate-600">Sin tickets en laboratorios en este periodo.</p>
            }
          </div>
        </section>

        <!-- PEDIDOS MÁS FRECUENTES -->
        <section class="tarjeta p-4">
          <div class="mb-3 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 class="font-semibold">Peticiones y pedidos más frecuentes</h3>
              <p class="text-[13px] font-medium text-slate-600">Mismo texto = mismo pedido</p>
            </div>
            <div class="flex gap-1">
              <button class="toque rounded-md border px-2 py-1 text-xs" [class]="!soloPeticiones() ? 'border-acento bg-acento text-white' : 'border-borde hover:border-borde-fuerte'"
                      (click)="soloPeticiones.set(false)">Todos</button>
              <button class="toque rounded-md border px-2 py-1 text-xs" [class]="soloPeticiones() ? 'border-acento bg-acento text-white' : 'border-borde hover:border-borde-fuerte'"
                      (click)="soloPeticiones.set(true)">Solo de docentes</button>
            </div>
          </div>
          <div class="overflow-x-auto">
            <table class="tabla tabla-apilada">
              <thead><tr><th>Pedido</th><th>Tipo</th><th>Lab.</th><th class="text-right">Veces</th><th class="text-right">Pend.</th><th>Último</th></tr></thead>
              <tbody>
                @for (p of pedidosVisibles(); track p.tipo + p.descripcion) {
                  <tr>
                    <td class="max-w-64">
                      <p class="truncate font-medium" [title]="p.descripcion">{{ p.descripcion }}</p>
                      @if (p.solicitantes) { <p class="truncate text-xs text-slate-600">Pidió: {{ p.solicitantes }}</p> }
                    </td>
                    <td class="text-sm whitespace-nowrap" data-etiqueta="Tipo">{{ tipos[p.tipo] }}</td>
                    <td class="text-sm" data-etiqueta="Lab.">{{ p.labs ?? '—' }}</td>
                    <td class="md:text-right font-semibold tabular-nums" data-etiqueta="Veces">{{ p.veces }}</td>
                    <td class="md:text-right tabular-nums" [class.text-atencion-texto]="p.pendientes > 0" data-etiqueta="Pend.">{{ p.pendientes }}</td>
                    <td class="text-sm whitespace-nowrap text-slate-600" data-etiqueta="Último">{{ p.ultimo | fecha: 'fechaHora' }}</td>
                  </tr>
                } @empty {
                  <tr><td colspan="6" class="py-6 text-center text-sm text-slate-600">{{ soloPeticiones() ? 'Sin pedidos de docentes en este periodo.' : 'Sin tickets en este periodo.' }}</td></tr>
                }
              </tbody>
            </table>
          </div>
        </section>
      </div>
    }
    @else {
      @if (cargando()) {
        <div class="h-72 animate-pulse rounded-lg bg-slate-100" role="status"><span class="sr-only">Cargando el uso de laboratorios…</span></div>
      } @else if (errorUso()) {
        <app-estado-error titulo="No se pudo cargar el uso de laboratorios" [mensaje]="errorUso()" [ocupado]="cargando()" (reintentar)="cargar()" />
      } @else {
        <app-estado-vacio class="tarjeta" titulo="Sin datos de uso de laboratorios" />
      }
    }
        }
      }
      </div>
    } @else {
      @if (cargando()) {
        <div class="space-y-4" role="status">
          <span class="sr-only">Cargando el desempeño…</span>
          <div class="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            @for (i of esqueleto; track i) { <div class="h-28 animate-pulse rounded-lg bg-slate-100"></div> }
          </div>
          <div class="h-72 animate-pulse rounded-lg bg-slate-100"></div>
          <div class="grid gap-4 lg:grid-cols-2">
            <div class="h-60 animate-pulse rounded-lg bg-slate-100"></div>
            <div class="h-60 animate-pulse rounded-lg bg-slate-100"></div>
          </div>
        </div>
      } @else if (error()) {
        <app-estado-error titulo="No se pudo cargar el desempeño" [mensaje]="error()" [ocupado]="cargando()" (reintentar)="cargar()" />
      } @else {
        <app-estado-vacio class="tarjeta" titulo="Sin datos para este periodo" descripcion="Elige otro mes o un rango de fechas." />
      }
    }

  `,
})
export class DesempenoComponent implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly op = inject(OperacionService);
  private readonly notificaciones = inject(NotificacionesService);

  protected readonly tipos = TIPOS;
  protected readonly turnos = TURNOS;
  protected readonly nombreRol = NOMBRE_ROL;
  protected readonly estadosPc = ESTADOS_PC;
  /** Today in La Paz, read on every use so a page left open across midnight moves on */
  protected get hoy(): string {
    return hoyDesempeno();
  }
  protected get mesActual(): string {
    return this.hoy.slice(0, 7);
  }

  protected readonly mes = signal(this.mesActual);
  /** Por mes, o entre dos fechas cualquiera */
  protected readonly modo = signal<'mes' | 'rango'>('mes');
  protected readonly desde = signal(ultimosDias(7).desde);
  protected readonly hasta = signal(ultimosDias(7).hasta);
  protected readonly atajos = [
    { texto: 'Últimos 7 días', dias: 7 },
    { texto: '30 días', dias: 30 },
    { texto: '90 días', dias: 90 },
  ];
  protected readonly errorRango = computed(() => {
    const desde = this.desde();
    const hasta = this.hasta();
    if (!desde || !hasta) return 'Elija las dos fechas.';
    if (hasta < desde) return 'La fecha «desde» no puede ser posterior a «hasta».';
    return diasEntre(desde, hasta) > MAXIMO_DIAS ? `El rango puede ser de hasta ${MAXIMO_DIAS} días.` : '';
  });
  /** Periodo consultado (el que muestran los datos y el que se exporta) */
  protected readonly periodo = signal(rangoMes(this.mesActual));
  protected readonly textoPeriodo = computed(() => {
    const { desde, hasta } = this.periodo();
    if (this.modo() === 'mes') {
      const [a, m] = desde.split('-').map(Number);
      return `Tickets, auxiliares, cierres de turno, PCs y uso de laboratorios de ${MESES[m - 1].toLowerCase()} de ${a}.`;
    }
    return `Del ${fechaNumerica(desde)} al ${fechaNumerica(hasta)} (${diasEntre(desde, hasta)} días).`;
  });

  /** Sección abierta, desde la URL (?seccion=pcs); sin valor o desconocida = resumen */
  readonly seccionUrl = input<string | undefined>(undefined, { alias: 'seccion' });
  protected readonly secciones = SECCIONES;
  protected readonly seccion = computed<Seccion>(() => SECCIONES.find((s) => s.clave === this.seccionUrl())?.clave ?? 'resumen');

  protected readonly datos = signal<Dashboard | null>(null);
  protected readonly cargando = signal(false);
  /** The period failed to load: shown instead of "Sin datos", which would read as an empty period */
  protected readonly error = signal<string | null>(null);
  protected readonly errorUso = signal<string | null>(null);

  /** Uso de laboratorios y análisis detallado (admin y encargado) */
  protected readonly uso = signal<UsoLabs | null>(null);
  protected readonly detalle = signal<Detalle | null>(null);
  protected readonly fallas = signal<Fallas | null>(null);
  protected readonly categoriasFalla = CATEGORIAS_FALLA;
  /** "Otras" que se agregaron a la lista en esta sesión */
  protected readonly agregadas = signal<Set<string>>(new Set());
  protected readonly soloPeticiones = signal(false);
  /** Placeholder cards of the loading skeleton */
  protected readonly esqueleto = [1, 2, 3, 4, 5, 6];
  protected readonly diasCortos = DIAS_CORTOS.slice(1);
  protected readonly diasLargos = DIAS_SEMANA.slice(1);

  /** Eje X de los gráficos por día: número de día (un solo mes) o dd/mm (varios meses), y fecha larga */
  protected readonly diasMes = computed(() => {
    const { desde, hasta } = this.periodo();
    const unMes = desde.slice(0, 7) === hasta.slice(0, 7);
    return (this.datos()?.por_dia ?? []).map((p) => (unMes ? this.diaNum(p.dia) : fechaCorta(p.dia)));
  });
  protected readonly titulosMes = computed(() => (this.datos()?.por_dia ?? []).map((p) => this.fechaLarga(p.dia)));
  // ---- Gráficos (ECharts vía app-grafico): opciones + tabla accesible de cada uno ----

  protected readonly gTicketsDia = computed(() => {
    const dias = this.datos()?.por_dia ?? [];
    return graficoLineas({
      categorias: this.diasMes(),
      titulos: this.titulosMes(),
      series: [
        { nombre: 'Tickets', color: SERIE_1, valores: dias.map((p) => p.tickets) },
        { nombre: 'Resueltos', color: SERIE_2, valores: dias.map((p) => p.resueltos), punteada: true },
      ],
    }, 'Día');
  });

  /**
   * Semanas × días de la semana con los tickets de cada día. El backend no cruza día ×
   * turno ni día × hora, así que el mapa se arma con `por_dia` (sin cambiar la API).
   */
  protected readonly mapaTickets = computed<GraficoListo>(() => {
    const dias = this.datos()?.por_dia ?? [];
    const filas = DIAS_CORTOS.slice(1);
    const lunesDe = (iso: string) => {
      const f = new Date(iso + 'T00:00:00');
      return sumarDias(iso, -((f.getDay() + 6) % 7));
    };
    const inicio = dias.length ? lunesDe(dias[0].dia) : '';
    const semanas: string[] = [];
    const celdas: [number, number, number][] = [];
    const fechas = new Map<string, string>();
    for (const p of dias) {
      const semana = Math.round(diasEntre(inicio, lunesDe(p.dia)) / 7);
      const fila = (new Date(p.dia + 'T00:00:00').getDay() + 6) % 7;
      semanas[semana] ??= fechaCorta(lunesDe(p.dia));
      celdas.push([semana, fila, p.tickets]);
      fechas.set(`${semana}-${fila}`, p.dia);
    }
    const columnas = Array.from(semanas, (s) => s ?? '');
    return {
      opciones: opcionesMapaCalor({
        x: columnas,
        y: filas,
        celdas,
        nombreValor: 'Tickets',
        tituloCelda: (x, y) => this.fechaLarga(fechas.get(`${x}-${y}`) ?? ''),
      }),
      tabla: {
        columnas: ['Semana del', ...DIAS_SEMANA.slice(1)],
        filas: columnas.map((c, x) => [c, ...filas.map((_, y) => celdas.find((v) => v[0] === x && v[1] === y)?.[2] ?? '—')]),
      },
      filas: filas.length,
    };
  });

  protected readonly gPorTipo = computed(() => {
    const t = this.datos()?.por_tipo ?? [];
    return graficoBarras({
      categorias: t.map((x) => TIPOS[x.tipo] ?? x.tipo),
      series: [{ nombre: 'Tickets', color: SERIE_1, valores: t.map((x) => x.tickets) }],
      extras: [{ nombre: 'Trabajos', valores: t.map((x) => x.trabajos) }],
    }, 'Tipo', 'horizontal', 180);
  });

  protected readonly gTicketsTurno = computed(() => {
    const t = this.detalle()?.tickets_por_turno ?? [];
    return graficoBarras(this.resueltosYPendientes(this.turnosDe(t), t), 'Turno');
  });

  protected readonly gTicketsSemana = computed(() => {
    const t = this.detalle()?.tickets_por_dia_semana ?? [];
    return graficoBarras({ ...this.resueltosYPendientes(this.diasCortos, t), titulos: this.diasLargos }, 'Día');
  });

  protected readonly gResolucion = computed(() => {
    const r = this.detalle()?.resolucion_por_tipo ?? [];
    return graficoBarras({
      categorias: r.map((x) => TIPOS[x.tipo] ?? x.tipo),
      unidad: ' h',
      series: [{ nombre: 'Promedio', color: SERIE_1, valores: r.map((x) => x.horas) }],
      extras: [{ nombre: 'Tickets', valores: r.map((x) => x.tickets) }],
    }, 'Tipo', 'horizontal', 180);
  });

  protected readonly gRanking = computed(() => {
    const a = this.datos()?.auxiliares ?? [];
    return graficoBarras({
      categorias: a.map((x, i) => `${i + 1}. ${x.nombre}`),
      titulos: a.map((x) => `${x.nombre} · ${this.etiquetaAuxiliar(x)}`),
      apiladas: true,
      series: [
        { nombre: 'Registró', color: SERIE_1, valores: a.map((x) => x.registrados) },
        { nombre: 'Colaboró', color: SERIE_2, valores: a.map((x) => x.colaboraciones) },
      ],
      extras: [
        { nombre: 'Trabajos registrados', valores: a.map((x) => x.trabajos) },
        { nombre: 'Resolvió', valores: a.map((x) => x.resueltos) },
        { nombre: 'PCs atendidas', valores: a.map((x) => x.pcs_atendidas) },
      ],
    }, 'Auxiliar', 'horizontal', 160);
  });

  protected readonly gCierresDia = computed(() => {
    const c = this.detalle()?.cierres.por_dia ?? [];
    return graficoBarras({
      categorias: this.diasMes(),
      titulos: this.titulosMes(),
      apiladas: true,
      series: [
        { nombre: 'A tiempo', color: COLOR_A_TIEMPO, valores: c.map((x) => x.a_tiempo) },
        { nombre: 'Con retraso', color: COLOR_RETRASO, valores: c.map((x) => x.con_retraso) },
        ...(c.some((x) => x.sin_horario) ? [{ nombre: 'Sin horario', color: COLOR_SIN_HORARIO, valores: c.map((x) => x.sin_horario) }] : []),
      ],
    }, 'Día');
  });

  protected readonly gCierresTurno = computed(() => {
    const t = this.detalle()?.cierres.por_turno ?? [];
    return graficoBarras({
      categorias: this.turnosDe(t),
      apiladas: true,
      series: [
        { nombre: 'A tiempo', color: COLOR_A_TIEMPO, valores: t.map((x) => x.a_tiempo) },
        { nombre: 'Con retraso', color: COLOR_RETRASO, valores: t.map((x) => x.con_retraso) },
        { nombre: 'Sin horario', color: COLOR_SIN_HORARIO, valores: t.map((x) => x.sin_horario) },
      ],
      extras: [{ nombre: 'Retraso promedio', valores: t.map((x) => (x.retraso_promedio ? this.retraso(x.retraso_promedio) : '—')) }],
    }, 'Turno', 'horizontal', 90);
  });

  protected readonly gObjetos = computed(() => {
    const l = this.detalle()?.objetos.por_lab ?? [];
    return graficoBarras({
      categorias: l.map((x) => x.codigo),
      series: [{ nombre: 'Objetos', color: SERIE_1, valores: l.map((x) => x.objetos) }],
    }, 'Laboratorio', 'horizontal', 90);
  });

  /** PCs de cada laboratorio por estado: mismos colores que los chips de estado */
  protected readonly gPcsLab = computed(() => {
    const l = this.datos()?.por_lab ?? [];
    return graficoBarras({
      categorias: l.map((x) => x.codigo),
      apiladas: true,
      series: ESTADOS_PC.map((e) => ({ nombre: e.texto, color: varEstado(e.clave), valores: l.map((x) => x.pcs[e.clave]) })),
      extras: [
        { nombre: 'Tickets del periodo', valores: l.map((x) => x.tickets) },
        { nombre: 'Sin resolver', valores: l.map((x) => x.pendientes) },
      ],
    }, 'Laboratorio', 'horizontal', 90);
  });

  protected readonly gFallas = computed(() => {
    const f = this.fallas()?.fallas ?? [];
    return graficoBarras({
      categorias: f.map((x, i) => `${i + 1}. ${x.falla}`),
      titulos: f.map((x) => x.falla),
      series: [{ nombre: 'Veces', color: SERIE_1, valores: f.map((x) => x.veces) }],
      extras: [
        { nombre: 'PCs distintas', valores: f.map((x) => x.pcs) },
        { nombre: 'Grupo', valores: f.map((x) => this.textoCategoriaFalla(x.categoria)) },
        { nombre: 'Laboratorios', valores: f.map((x) => x.labs ?? '—') },
      ],
    }, 'Falla', 'horizontal', 200);
  });

  protected readonly gPiezas = computed(() => {
    const p = this.fallas()?.piezas ?? [];
    return graficoBarras({
      categorias: p.map((x) => x.pieza),
      series: [{ nombre: 'Veces', color: SERIE_2, valores: p.map((x) => x.veces) }],
    }, 'Pieza', 'horizontal', 160);
  });

  protected readonly gUsoDia = computed(() =>
    graficoLineas({ categorias: this.diasMes(), titulos: this.titulosMes(), unidad: ' h', series: this.seriesUso(this.detalle()?.uso_por_dia ?? []) }, 'Día'));

  protected readonly gUsoSemana = computed(() =>
    graficoBarras({
      categorias: this.diasCortos, titulos: this.diasLargos, unidad: ' h', apiladas: true,
      series: this.seriesUso(this.detalle()?.uso_por_dia_semana ?? []),
    }, 'Día'));

  protected readonly gHorasPico = computed(() => {
    const h = this.detalle()?.uso_por_hora ?? [];
    return graficoBarras({
      categorias: this.horasCortas(h), titulos: this.horasLargas(h), unidad: ' h', apiladas: true, series: this.seriesUso(h),
    }, 'Franja');
  });

  protected readonly gMaterias = computed(() => {
    const m = this.uso()?.materias ?? [];
    return graficoBarras({
      categorias: m.map((x, i) => `${i + 1}. ${x.materia}`),
      titulos: m.map((x) => x.materia),
      unidad: ' h',
      series: [{ nombre: 'Horas', color: SERIE_1, valores: m.map((x) => x.horas) }],
      extras: [
        { nombre: 'Clases dictadas', valores: m.map((x) => x.sesiones) },
        { nombre: 'De ellas cedidas', valores: m.map((x) => x.cedidas) },
        { nombre: 'Docentes', valores: m.map((x) => x.docentes) },
        { nombre: 'Laboratorios', valores: m.map((x) => x.labs) },
      ],
    }, 'Materia', 'horizontal', 200);
  });

  protected readonly gEventos = computed(() => {
    const e = this.uso()?.eventos ?? [];
    return graficoBarras({
      categorias: e.map((x) => x.titulo),
      titulos: e.map((x) => `${x.titulo} (${x.tipo})`),
      unidad: ' h',
      series: [{ nombre: 'Horas', color: SERIE_2, valores: e.map((x) => x.horas) }],
      extras: [
        { nombre: 'Días', valores: e.map((x) => x.dias) },
        { nombre: 'Laboratorios', valores: e.map((x) => x.labs) },
      ],
    }, 'Evento', 'horizontal', 180);
  });

  protected readonly gCarreras = computed(() => {
    const c = this.detalle()?.carreras ?? [];
    return graficoBarras({
      categorias: c.map((x) => x.carrera),
      titulos: c.map((x) => x.nombre),
      unidad: ' h',
      series: [{ nombre: 'Horas', color: SERIE_1, valores: c.map((x) => x.horas) }],
      extras: [
        { nombre: 'Clases', valores: c.map((x) => x.sesiones) },
        { nombre: 'Materias', valores: c.map((x) => x.materias) },
        { nombre: 'Docentes', valores: c.map((x) => x.docentes) },
      ],
    }, 'Carrera', 'horizontal', 120);
  });

  protected readonly gDocentes = computed(() => {
    const d = this.detalle()?.docentes ?? [];
    return graficoBarras({
      categorias: d.map((x, i) => `${i + 1}. ${x.docente}`),
      titulos: d.map((x) => x.docente),
      unidad: ' h',
      series: [{ nombre: 'Horas', color: SERIE_1, valores: d.map((x) => x.horas) }],
      extras: [
        { nombre: 'Clases', valores: d.map((x) => x.sesiones) },
        { nombre: 'Pedidos a auxiliares', valores: d.map((x) => x.pedidos) },
        { nombre: 'Materias', valores: d.map((x) => x.materias) },
      ],
    }, 'Docente', 'horizontal', 180);
  });

  protected readonly gHorasLab = computed(() => {
    const l = this.uso()?.por_lab ?? [];
    return graficoBarras({
      categorias: l.map((x) => x.codigo),
      unidad: ' h',
      apiladas: true,
      series: [
        { nombre: 'Clases', color: SERIE_1, valores: l.map((x) => x.clase) },
        { nombre: 'Cedidas', color: SERIE_3, valores: l.map((x) => x.cesion) },
        { nombre: 'Eventos', color: SERIE_2, valores: l.map((x) => x.evento) },
      ],
      extras: [{ nombre: 'Materia principal', valores: l.map((x) => x.materia_top ?? '—') }],
    }, 'Laboratorio', 'horizontal', 90);
  });

  /** Resueltos y sin resolver, apilados (por turno, por día de la semana) */
  private resueltosYPendientes(categorias: string[], lista: { tickets: number; resueltos: number }[]): ConfigCartesiano {
    return {
      categorias,
      apiladas: true,
      series: [
        { nombre: 'Resueltos', color: SERIE_1, valores: lista.map((x) => x.resueltos) },
        { nombre: 'Sin resolver', color: SERIE_2, valores: lista.map((x) => x.tickets - x.resueltos) },
      ],
    };
  }
  protected readonly pctATiempo = computed(() => {
    const c = this.detalle()?.cierres;
    const con = c ? c.a_tiempo + c.con_retraso : 0;
    return con ? Math.round((c!.a_tiempo / con) * 100) : 0;
  });
  protected readonly labMasUsado = computed(() => {
    const labs = (this.uso()?.por_lab ?? []).filter((l) => this.totalLab(l) > 0);
    return labs.length ? labs.reduce((a, b) => (this.totalLab(b) > this.totalLab(a) ? b : a)) : null;
  });
  protected readonly pedidosVisibles = computed(() =>
    (this.uso()?.pedidos ?? []).filter((p) => !this.soloPeticiones() || p.tipo === 'docente').slice(0, 10));

  protected readonly variacion = computed(() => {
    const k = this.datos()?.kpis;
    return k && k.tickets_anterior ? ((k.tickets - k.tickets_anterior) / k.tickets_anterior) * 100 : null;
  });
  protected readonly pctResueltos = computed(() => {
    const k = this.datos()?.kpis;
    return k?.tickets ? Math.round((k.resueltos / k.tickets) * 100) : 0;
  });
  /** Totales por categoría (docente, técnico, personal, cambios de estado) */
  protected readonly porCategoria = computed(() => {
    const textos: Record<CategoriaTicket, string> = {
      docente: 'Atención a docente', tecnico: 'Técnico', personal: 'Atención personal', laboratorio: 'Abrir / cerrar lab',
      sistema: 'Cambios de estado',
    };
    const totales = new Map<CategoriaTicket, number>();
    for (const t of this.datos()?.por_tipo ?? []) {
      const c = TIPOS_TICKET[t.tipo]?.categoria ?? 'sistema';
      totales.set(c, (totales.get(c) ?? 0) + t.tickets);
    }
    return [...totales].map(([c, tickets]) => ({ texto: textos[c], tickets, clase: COLOR_CATEGORIA[c] }));
  });
  protected readonly diasConTrabajo = computed(() => (this.datos()?.por_dia ?? []).filter((p) => p.tickets).length);

  /** Indicadores de las otras áreas para el resumen (cada uno abre su sección) */
  protected readonly resumenExtra = computed(() => {
    const d = this.datos();
    const x = this.detalle();
    const u = this.uso();
    const f = this.fallas();
    const lista: { titulo: string; valor: string | number; nota: string; seccion: Seccion; alerta?: boolean }[] = [];
    if (d) {
      const pcs = d.auxiliares.reduce((suma, a) => suma + a.pcs_atendidas, 0);
      lista.push({ titulo: 'PCs atendidas', valor: pcs, nota: `por ${d.auxiliares.filter((a) => this.ticketsDe(a)).length} auxiliares`, seccion: 'auxiliares' });
    }
    if (x) {
      lista.push({ titulo: 'Cierres a tiempo', valor: `${this.pctATiempo()}%`, nota: `${x.cierres.total} cierres de turno`, seccion: 'auxiliares' });
      lista.push({
        titulo: 'Cierres con retraso', valor: x.cierres.con_retraso, seccion: 'auxiliares', alerta: x.cierres.con_retraso > 0,
        nota: x.cierres.retraso_promedio ? `prom. ${this.retraso(x.cierres.retraso_promedio)}` : 'sin retrasos',
      });
    }
    if (u) {
      lista.push({ titulo: 'Horas de clase', valor: Math.round(u.totales.horas_clase), nota: `${u.totales.materias} materias`, seccion: 'uso' });
    }
    if (f) lista.push({ titulo: 'PCs reincidentes', valor: f.reincidentes.length, nota: `${f.total} reparaciones`, seccion: 'pcs', alerta: f.reincidentes.length > 0 });
    if (x) lista.push({ titulo: 'PCs dadas de baja', valor: x.bajas.length, nota: `${x.objetos.en_custodia} objetos en custodia`, seccion: 'pcs', alerta: x.bajas.length > 0 });
    return lista;
  });

  ngOnInit(): void {
    void this.cargar();
  }

  protected usarMes(): void {
    if (this.modo() === 'mes') return;
    this.modo.set('mes');
    void this.cargar();
  }

  /** Pasa a "entre fechas" empezando por el periodo que se está viendo (sin días futuros) */
  protected usarRango(): void {
    if (this.modo() === 'rango') return;
    const { desde, hasta } = this.periodo();
    this.desde.set(desde);
    const hoy = this.hoy;
    this.hasta.set(hasta > hoy ? hoy : hasta);
    this.modo.set('rango');
  }

  /** Últimos N días hasta hoy */
  protected aplicarAtajo(dias: number): void {
    const { desde, hasta } = ultimosDias(dias);
    this.hasta.set(hasta);
    this.desde.set(desde);
    void this.cargar();
  }

  /** Abre una sección y la deja en la URL (el botón atrás vuelve a la anterior) */
  protected irA(seccion: Seccion): void {
    void this.router.navigate([], {
      queryParams: { seccion: seccion === 'resumen' ? null : seccion },
      queryParamsHandling: 'merge',
    });
  }

  /** Shift in force today under the name in the ranking, plus the Encargado role */
  protected etiquetaAuxiliar(a: Dashboard['auxiliares'][number]): string {
    const turno = a.turno ? TURNOS[a.turno] : 'Sin turno';
    return a.rol === 'encargado' ? `${turno} · ${NOMBRE_ROL.encargado}` : turno;
  }

  /** Tickets taken part in (older databases only send `participaciones`) */
  protected ticketsDe(a: Dashboard['auxiliares'][number]): number {
    return a.tickets ?? a.participaciones;
  }

  protected cambiarMes(mes: string): void {
    if (!mes) return;
    this.mes.set(mes);
    void this.cargar();
  }

  protected moverMes(delta: number): void {
    const [a, m] = this.mes().split('-').map(Number);
    const f = new Date(a, m - 1 + delta, 1);
    const mes = `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}`;
    if (mes > this.mesActual) return;
    this.cambiarMes(mes);
  }

  protected async cargar(): Promise<void> {
    if (this.modo() === 'rango' && this.errorRango()) return;
    const { desde, hasta } = this.modo() === 'mes' ? rangoMes(this.mes()) : { desde: this.desde(), hasta: this.hasta() };
    this.periodo.set({ desde, hasta });
    // Each request carries its number: an answer for an older period is dropped (upstream 7accd4a)
    const n = ++this.consulta;
    this.cargando.set(true);
    void this.cargarUso(desde, hasta, n);
    void this.cargarDetalle(desde, hasta, n);
    void this.cargarFallas(desde, hasta, n);
    try {
      const datos = await this.leerDashboard<Dashboard>('operacion', desde, hasta);
      if (n === this.consulta) {
        this.datos.set(datos);
        this.error.set(null);
      }
    } catch (e) {
      if (n !== this.consulta) return;
      this.datos.set(null);
      this.error.set(mensajeDe(e));
    } finally {
      if (n === this.consulta) this.cargando.set(false);
    }
  }

  /** Number of the last request */
  private consulta = 0;

  /** GET /api/asignacion/dashboard/<nombre>: el JSON de horarios.fn_dashboard_<nombre> tal cual */
  private leerDashboard<T>(nombre: 'operacion' | 'uso' | 'detalle' | 'fallas', desde: string, hasta: string): Promise<T> {
    return this.api.get<T>(`/dashboard/${nombre}`, { desde, hasta });
  }

  private async cargarUso(desde: string, hasta: string, n: number): Promise<void> {
    try {
      const datos = await this.leerDashboard<UsoLabs>('uso', desde, hasta);
      if (n === this.consulta) {
        this.uso.set(datos);
        this.errorUso.set(null);
      }
    } catch (e) {
      if (n !== this.consulta) return;
      this.uso.set(null);
      this.errorUso.set(mensajeDe(e));
    }
  }

  private async cargarDetalle(desde: string, hasta: string, n: number): Promise<void> {
    try {
      const datos = await this.leerDashboard<Detalle>('detalle', desde, hasta);
      if (n === this.consulta) this.detalle.set(datos);
    } catch (e) {
      if (n !== this.consulta) return;
      this.detalle.set(null);
      this.notificaciones.error(e, 'No se cargó el análisis detallado');
    }
  }

  private async cargarFallas(desde: string, hasta: string, n: number): Promise<void> {
    try {
      const datos = await this.leerDashboard<Fallas>('fallas', desde, hasta);
      if (n === this.consulta) this.fallas.set(datos);
    } catch (e) {
      if (n !== this.consulta) return;
      this.fallas.set(null);
      this.notificaciones.error(e, 'No se cargaron las fallas');
    }
  }

  protected textoCategoriaFalla(c: CategoriaFalla): string {
    return CATEGORIAS_FALLA.find((x) => x.valor === c)?.texto ?? c;
  }

  /** Convierte una "Otra" muy repetida en botón de la ficha */
  protected async agregarOtra(texto: string, categoria: CategoriaFalla): Promise<void> {
    try {
      if (!this.op.fallas().length) await this.op.cargarFallas();
      await this.op.agregarFalla(texto.slice(0, 60), categoria);
      this.agregadas.update((s) => new Set(s).add(texto.toLowerCase()));
      this.notificaciones.exito(`"${texto}" ya aparece como botón en la ficha de reparación.`);
    } catch (e) {
      this.notificaciones.error(e, 'No se agregó a la lista');
    }
  }

  /** Clases, cedidas y eventos de una lista de horas de uso: azul, aguamarina (además punteada) y naranja */
  private seriesUso(lista: HorasUso[]): SerieDatos[] {
    return [
      { nombre: 'Clases', color: SERIE_1, valores: lista.map((x) => x.clase) },
      { nombre: 'Cedidas', color: SERIE_3, valores: lista.map((x) => x.cesion), punteada: true },
      { nombre: 'Eventos', color: SERIE_2, valores: lista.map((x) => x.evento) },
    ];
  }

  /** Alto de un gráfico de barras horizontales: una fila por categoría */
  protected alto(g: GraficoListo, minimo = 120): number {
    return altoHorizontal(g.filas, 30, minimo);
  }

  private turnosDe(lista: { turno: TurnoCodigo }[]): string[] {
    return lista.map((t) => TURNOS[t.turno]);
  }

  private horasCortas(lista: { hora: number }[]): string[] {
    return lista.map((h) => String(h.hora));
  }

  private horasLargas(lista: { hora: number }[]): string[] {
    const dos = (n: number) => String(n).padStart(2, '0');
    return lista.map((h) => `${dos(h.hora)}:00 – ${dos(h.hora + 1)}:00`);
  }

  /** 85 -> '1 h 25 min' */
  protected retraso(minutos: number): string {
    return textoRetraso(minutos);
  }

  protected totalLab(l: UsoLabs['por_lab'][number]): number {
    return l.clase + l.cesion + l.evento;
  }

  protected diaNum(fecha: string): string {
    return String(Number(fecha.slice(8, 10)));
  }

  protected esFinde(fecha: string): boolean {
    return new Date(fecha + 'T00:00:00').getDay() === 0;
  }

  protected fechaLarga(fecha: string): string {
    return formatoFecha(fecha, 'larga');
  }

  protected claseEstado(e: EstadoPc): string {
    return ESTADOS_PC.find((s) => s.clave === e)?.clase ?? '';
  }

  protected textoEstado(e: EstadoPc): string {
    return ESTADOS_PC.find((s) => s.clave === e)?.texto ?? e;
  }

  protected exportar(): void {
    const d = this.datos();
    if (!d) return;
    const filas = d.auxiliares.map((a) => [
      a.nombre, a.turno ? TURNOS[a.turno] : '', this.ticketsDe(a), a.registrados, a.trabajos,
      a.colaboraciones, a.resueltos, a.escaladas ?? 0, a.pcs_atendidas, a.reportes, a.tareas_hechas,
    ]);
    const { desde, hasta } = this.periodo();
    descargarCsv(this.modo() === 'mes' ? `desempeno-${desde.slice(0, 7)}.csv` : `desempeno-${desde}-a-${hasta}.csv`,
      ['Auxiliar', 'Turno', 'Tickets', 'Registró', 'Trabajos', 'Colaboró', 'Resolvió', 'A Soporte', 'PCs atendidas', 'Reportes de turno', 'Tareas hechas'], filas);
  }
}

function mensajeDe(e: unknown): string {
  return e instanceof Error ? e.message : 'No se pudo cargar la información.';
}
