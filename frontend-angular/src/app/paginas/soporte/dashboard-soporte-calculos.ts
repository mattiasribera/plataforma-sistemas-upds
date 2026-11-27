import { DIAS_SEMANA, MESES, deIso, sumarDias } from '../../core/fechas';
import { DashboardSoporte } from '../../core/panel-soporte.service';

/**
 * Pure helpers of the Soporte dashboard (no backend changes): the period presets and the
 * period they are compared with, the KPI changes, the automatic findings, the team table
 * and the month calendar, all computed from GET /atenciones/dashboard answers.
 */

export type RangoDashboard = 'este_mes' | 'mes_pasado' | 'tres_meses' | 'este_anio' | 'personalizado';

export const RANGOS_DASHBOARD: readonly { valor: RangoDashboard; texto: string }[] = [
  { valor: 'este_mes', texto: 'Este mes' },
  { valor: 'mes_pasado', texto: 'Mes pasado' },
  { valor: 'tres_meses', texto: 'Últimos 3 meses' },
  { valor: 'este_anio', texto: 'Este año' },
  { valor: 'personalizado', texto: 'Personalizado' },
];

/** Months "YYYY-MM", both included (what the API takes) */
export interface MesesDashboard {
  desde: string;
  hasta: string;
}

export interface PeriodoDashboard {
  actual: MesesDashboard;
  /** The same number of months right before (Este año: the same months of last year) */
  anterior: MesesDashboard;
  /**
   * When the current period is still running, the previous one is only counted up to the same
   * point (ISO date); null when both are complete.
   */
  corteAnterior: string | null;
  /** "del 1 al 16 de noviembre", "octubre 2026", "sep – nov 2026" */
  etiqueta: string;
  /** What the changes are against: "los mismos días de octubre", "septiembre" */
  etiquetaAnterior: string;
}

const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** "YYYY-MM" plus n months (n may be negative) */
export function sumarMeses(mes: string, n: number): string {
  const [a, m] = mes.split('-').map(Number);
  const total = a * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

/** Months from desde to hasta, both included */
export function cantidadMeses(r: MesesDashboard): number {
  const [a1, m1] = r.desde.split('-').map(Number);
  const [a2, m2] = r.hasta.split('-').map(Number);
  return (a2 - a1) * 12 + (m2 - m1) + 1;
}

function nombreMes(mes: string): string {
  return MESES[Number(mes.slice(5, 7)) - 1].toLowerCase();
}

/** Last day of a month as ISO */
export function finDeMes(mes: string): string {
  return sumarDias(`${sumarMeses(mes, 1)}-01`, -1);
}

/** The same calendar day n months later, kept inside the month (31 → 30 or 28) */
function mismoDia(fecha: string, n: number): string {
  const mes = sumarMeses(fecha.slice(0, 7), n);
  const fin = finDeMes(mes);
  const dia = `${mes}-${fecha.slice(8, 10)}`;
  return dia > fin ? fin : dia;
}

function etiquetaMeses(r: MesesDashboard): string {
  if (r.desde === r.hasta) return `${nombreMes(r.desde)} ${r.desde.slice(0, 4)}`;
  const [a1, a2] = [r.desde.slice(0, 4), r.hasta.slice(0, 4)];
  const ini = MESES_CORTOS[Number(r.desde.slice(5, 7)) - 1];
  const fin = MESES_CORTOS[Number(r.hasta.slice(5, 7)) - 1];
  return a1 === a2 ? `${ini} – ${fin} ${a2}` : `${ini} ${a1} – ${fin} ${a2}`;
}

/** The months of a preset (or of the custom range) and the period it is compared with */
export function periodoDashboard(rango: RangoDashboard, hoy: string, propio?: MesesDashboard): PeriodoDashboard {
  const mes = hoy.slice(0, 7);
  let actual: MesesDashboard;
  let anterior: MesesDashboard;
  let etiquetaAnterior: string;
  switch (rango) {
    case 'este_mes':
      actual = { desde: mes, hasta: mes };
      anterior = { desde: sumarMeses(mes, -1), hasta: sumarMeses(mes, -1) };
      etiquetaAnterior = nombreMes(anterior.desde);
      break;
    case 'mes_pasado':
      actual = { desde: sumarMeses(mes, -1), hasta: sumarMeses(mes, -1) };
      anterior = { desde: sumarMeses(mes, -2), hasta: sumarMeses(mes, -2) };
      etiquetaAnterior = nombreMes(anterior.desde);
      break;
    case 'tres_meses':
      actual = { desde: sumarMeses(mes, -2), hasta: mes };
      anterior = { desde: sumarMeses(mes, -5), hasta: sumarMeses(mes, -3) };
      etiquetaAnterior = 'los 3 meses anteriores';
      break;
    case 'este_anio':
      actual = { desde: `${mes.slice(0, 4)}-01`, hasta: mes };
      anterior = { desde: sumarMeses(actual.desde, -12), hasta: sumarMeses(mes, -12) };
      etiquetaAnterior = `el mismo período de ${anterior.desde.slice(0, 4)}`;
      break;
    default: {
      actual = propio ?? { desde: mes, hasta: mes };
      const n = cantidadMeses(actual);
      anterior = { desde: sumarMeses(actual.desde, -n), hasta: sumarMeses(actual.desde, -1) };
      etiquetaAnterior = n === 1 ? nombreMes(anterior.desde) : 'el período anterior';
    }
  }
  const enCurso = actual.hasta >= mes;
  const n = rango === 'este_anio' ? 12 : cantidadMeses(actual);
  const corteAnterior = enCurso ? mismoDia(hoy, -n) : null;
  let etiqueta = etiquetaMeses(actual);
  if (enCurso && actual.desde === actual.hasta) {
    etiqueta = `del 1 al ${Number(hoy.slice(8, 10))} de ${nombreMes(mes)}`;
    etiquetaAnterior = `los mismos días de ${etiquetaAnterior}`;
  } else if (enCurso && rango === 'este_anio') {
    etiqueta = `${etiquetaMeses(actual)} (hasta hoy)`;
  }
  return { actual, anterior, corteAnterior, etiqueta, etiquetaAnterior };
}

type DatosDia = DashboardSoporte['charts']['calendario']['datos'];

/** Cases of the previous period up to the cut (all of them without a cut) */
export function totalHasta(datos: DatosDia, corte: string | null): number {
  return datos.reduce((s, [fecha, total]) => (corte === null || fecha <= corte ? s + total : s), 0);
}

/** Percentage change rounded to an integer; null without a base */
export function variacion(actual: number, anterior: number): number | null {
  if (!anterior) return null;
  return Math.round(((actual - anterior) * 100) / anterior);
}

/** "Redes/Conectividad" → "Redes" (the full name goes in the note) */
export function categoriaCorta(categoria: string | null): string {
  return (categoria ?? '—').split('/')[0];
}

/** "Diego Vargas Rojas" → "Diego V." */
export function nombreCorto(nombre: string): string {
  const p = (nombre ?? '').trim().split(/\s+/).filter(Boolean);
  return p.length > 1 ? `${p[0]} ${p[1][0]}.` : (p[0] ?? '');
}

// --- Findings ---------------------------------------------------------------------------------

/** Where a finding sends the user: a tab of the board */
export type DestinoHallazgo = 'demanda' | 'areas' | 'equipo';

/** A sentence in pieces; `fuerte` pieces are bold */
export interface Hallazgo {
  clave: string;
  icono: string;
  tono: 'acento' | 'violeta' | 'turno';
  partes: { texto: string; fuerte?: boolean }[];
  enlace: string;
  destino: DestinoHallazgo;
  /** A finding about one day opens that day's attentions instead of a tab */
  fecha?: string;
}

/** Up to three findings of the period: the busiest day, an area and a technician */
export function hallazgos(actual: DashboardSoporte, anterior: DashboardSoporte | null, p: PeriodoDashboard, hoy: string): Hallazgo[] {
  // The area and technician findings say which period they talk about
  const cuando = { texto: p.etiqueta.startsWith('del ') ? `D${p.etiqueta.slice(1)}, ` : `En ${p.etiqueta}, ` };
  return [hallazgoDia(actual, hoy), hallazgoArea(actual, anterior, p, cuando), hallazgoTecnico(actual, cuando)].filter((h): h is Hallazgo => h !== null);
}

function hallazgoDia(d: DashboardSoporte, hoy: string): Hallazgo | null {
  const datos = d.charts.calendario.datos.filter(([f]) => f <= hoy);
  if (datos.length < 5) return null;
  const [fecha, total] = datos.reduce((max, x) => (x[1] > max[1] ? x : max));
  const dow = deIso(fecha).getDay();
  // Same weekday, every such day in the range up to today (days with no cases count as 0)
  const porDia = new Map(datos);
  const mismos: number[] = [];
  for (let f = d.charts.calendario.inicio ?? fecha; f <= (d.charts.calendario.fin ?? fecha); f = sumarDias(f, 1)) {
    if (f !== fecha && deIso(f).getDay() === dow) mismos.push(porDia.get(f) ?? 0);
  }
  const nombre = DIAS_SEMANA[dow === 0 ? 7 : dow].toLowerCase();
  const partes: Hallazgo['partes'] = [
    { texto: `El ${nombre} ${Number(fecha.slice(8, 10))} de ${MESES[Number(fecha.slice(5, 7)) - 1].toLowerCase()}`, fuerte: true },
    { texto: ' fue el día más cargado: ' },
    { texto: `${total} ${total === 1 ? 'atención' : 'atenciones'}`, fuerte: true },
  ];
  const promedio = mismos.length ? mismos.reduce((a, b) => a + b, 0) / mismos.length : 0;
  if (promedio > 0) {
    const r = total / promedio;
    if (r >= 1.8) partes.push({ texto: `, ${r >= 2.5 ? 'más del doble' : 'casi el doble'} de un ${nombre} normal` });
    else if (r >= 1.2) partes.push({ texto: `, un ${Math.round((r - 1) * 100)}% más que un ${nombre} normal` });
  }
  partes.push({ texto: '.' });
  return { clave: 'dia', icono: 'calendario', tono: 'acento', partes, enlace: 'Ver las atenciones de ese día', destino: 'demanda', fecha };
}

function hallazgoArea(d: DashboardSoporte, anterior: DashboardSoporte | null, p: PeriodoDashboard, cuando: Hallazgo['partes'][number]): Hallazgo | null {
  const total = d.charts.total;
  const areas = d.charts.top_areas;
  if (!total || !areas.length) return null;
  const totalAnt = anterior?.charts.total ?? 0;
  if (anterior && totalAnt) {
    const antes = new Map(anterior.charts.top_areas.map((a) => [a.area, a.total / totalAnt]));
    let mejor: { area: string; ahora: number; antes: number } | null = null;
    for (const a of areas) {
      const ahora = a.total / total;
      const previo = antes.get(a.area) ?? 0;
      if (a.total >= 5 && previo > 0 && ahora / previo >= 1.5 && (!mejor || ahora / previo > mejor.ahora / mejor.antes)) {
        mejor = { area: a.area, ahora, antes: previo };
      }
    }
    if (mejor) {
      return {
        clave: 'area', icono: 'ubicacion', tono: 'violeta', enlace: 'Ver las áreas', destino: 'areas',
        partes: [
          cuando,
          { texto: mejor.area, fuerte: true },
          { texto: ' pidió el ' },
          { texto: `${Math.round(mejor.ahora * 100)}%`, fuerte: true },
          { texto: ` de las atenciones; en ${p.etiquetaAnterior.replace(/^los mismos días de /, '')} era el ${Math.round(mejor.antes * 100)}%.` },
        ],
      };
    }
  }
  const top = areas[0];
  return {
    clave: 'area', icono: 'ubicacion', tono: 'violeta', enlace: 'Ver las áreas', destino: 'areas',
    partes: [
      cuando,
      { texto: top.area, fuerte: true },
      { texto: ' fue el área que más pidió: ' },
      { texto: `${Math.round((top.total * 100) / total)}%`, fuerte: true },
      { texto: ' de las atenciones.' },
    ],
  };
}

function hallazgoTecnico(d: DashboardSoporte, cuando: Hallazgo['partes'][number]): Hallazgo | null {
  const total = d.charts.total;
  if (!total) return null;
  const pctEquipo = (d.charts.fuera_de_turno * 100) / total;
  const candidatos = d.charts.scatter.datos.filter(([casos, , , pct]) => casos >= 10 && pct >= pctEquipo + 10);
  if (candidatos.length) {
    const [, , nombre, pct] = candidatos.reduce((max, x) => (x[3] > max[3] ? x : max));
    return {
      clave: 'tecnico', icono: 'luna', tono: 'turno', enlace: 'Ver el equipo', destino: 'equipo',
      partes: [
        cuando,
        { texto: nombreCorto(nombre), fuerte: true },
        { texto: ' hizo el ' },
        { texto: `${Math.round(pct)}%`, fuerte: true },
        { texto: ` de sus atenciones fuera de turno (el equipo, ${Math.round(pctEquipo)}%).` },
      ],
    };
  }
  const tecnicos = d.charts.radar.tecnicos;
  if (tecnicos.length < 2) return null;
  const top = tecnicos[0];
  const pct = Math.round((top.total * 100) / total);
  if (pct < 25) return null;
  return {
    clave: 'tecnico', icono: 'equipo', tono: 'acento', enlace: 'Ver el equipo', destino: 'equipo',
    partes: [
      cuando,
      { texto: nombreCorto(top.nombre), fuerte: true },
      { texto: ' hizo el ' },
      { texto: `${pct}%`, fuerte: true },
      { texto: ' de las atenciones del equipo.' },
    ],
  };
}

// --- Team table -------------------------------------------------------------------------------

export interface FilaEquipo {
  id: number;
  nombre: string;
  atenciones: number;
  fuera: number;
  pctFuera: number;
  colaboraciones: number;
  categoriaTop: string | null;
}

export type OrdenEquipo = 'nombre' | 'atenciones' | 'fuera' | 'colaboraciones';

/** One row per technician with cases in the period (radar = cases by category) */
export function filasEquipo(d: DashboardSoporte): FilaEquipo[] {
  const fuera = new Map(d.charts.scatter.datos.map(([, f, nombre, pct]) => [nombre, { f, pct }]));
  const colab = new Map(d.charts.colaboraciones.labels.map((l, i) => [l, d.charts.colaboraciones.values[i] ?? 0]));
  const ejes = d.charts.radar.ejes;
  return d.charts.radar.tecnicos.map((t) => {
    let top = -1;
    t.valores.forEach((v, i) => { if (v > 0 && (top < 0 || v > t.valores[top])) top = i; });
    return {
      id: t.id,
      nombre: t.nombre,
      atenciones: t.total,
      fuera: fuera.get(t.nombre)?.f ?? 0,
      pctFuera: fuera.get(t.nombre)?.pct ?? 0,
      colaboraciones: colab.get(t.nombre) ?? 0,
      categoriaTop: top >= 0 ? ejes[top] : null,
    };
  });
}

/** Sorted copy: numbers high to low, names A to Z (ties by name) */
export function ordenarEquipo(filas: readonly FilaEquipo[], orden: OrdenEquipo): FilaEquipo[] {
  return [...filas].sort((a, b) =>
    orden === 'nombre'
      ? a.nombre.localeCompare(b.nombre, 'es')
      : (orden === 'fuera' ? b.pctFuera - a.pctFuera : b[orden] - a[orden]) || a.nombre.localeCompare(b.nombre, 'es'));
}

// --- Month calendar ---------------------------------------------------------------------------

export interface CeldaCalendario {
  fecha: string;
  dia: number;
  /** Cases of the day; null outside the period or in the future */
  valor: number | null;
  fuera: boolean;
  futuro: boolean;
  hoy: boolean;
}

/** Weeks (Monday first) covering the whole months of the period */
export function semanasCalendario(meses: MesesDashboard, datos: DatosDia, hoy: string): CeldaCalendario[][] {
  const inicio = `${meses.desde}-01`;
  const fin = finDeMes(meses.hasta);
  const porDia = new Map(datos);
  const dow = (f: string) => (deIso(f).getDay() + 6) % 7;
  const semanas: CeldaCalendario[][] = [];
  for (let f = sumarDias(inicio, -dow(inicio)); f <= fin || dow(f) !== 0; f = sumarDias(f, 1)) {
    if (dow(f) === 0) semanas.push([]);
    const fuera = f < inicio || f > fin;
    const futuro = f > hoy;
    semanas.at(-1)!.push({ fecha: f, dia: Number(f.slice(8, 10)), valor: fuera || futuro ? null : (porDia.get(f) ?? 0), fuera, futuro, hoy: f === hoy });
  }
  return semanas;
}

/** SVG path of a small trend line (w × h box, 3px margin) */
export function rutaSpark(valores: readonly number[], w = 80, h = 28): string {
  if (valores.length < 2) return '';
  const max = Math.max(...valores);
  const min = Math.min(...valores);
  return valores
    .map((v, i) => `${i ? 'L' : 'M'}${((i * w) / (valores.length - 1)).toFixed(1)} ${(h - 3 - ((v - min) / (max - min || 1)) * (h - 6)).toFixed(1)}`)
    .join(' ');
}

/** Daily cases of the period up to today (days with none are 0), for the sparkline */
export function serieDiaria(meses: MesesDashboard, datos: DatosDia, hoy: string): number[] {
  const porDia = new Map(datos);
  const fin = finDeMes(meses.hasta) < hoy ? finDeMes(meses.hasta) : hoy;
  const serie: number[] = [];
  for (let f = `${meses.desde}-01`; f <= fin; f = sumarDias(f, 1)) serie.push(porDia.get(f) ?? 0);
  return serie;
}

// --- Areas ------------------------------------------------------------------------------------

/** An area of the Áreas tab with its sector › dependency path */
export interface AreaDashboard {
  id: number;
  nombre: string;
  /** "Administrativos › Sistemas" (or only the sector) */
  ruta: string;
  total: number;
  /** Cases of the previous period (null without one) */
  antes: number | null;
}

/** Areas with cases in the period, most first */
export function listaAreas(d: DashboardSoporte, anterior: DashboardSoporte | null): AreaDashboard[] {
  const { padres, grupos, areas } = d.charts.arbol_conteos;
  const sector = new Map(padres.map((p) => [p.id, p.nombre]));
  const grupo = new Map(grupos.map((g) => [g.id, g.nombre]));
  const previo = anterior ? new Map(anterior.charts.arbol_conteos.areas.map((a) => [a.id, a.total])) : null;
  return areas
    .filter((a) => a.total > 0)
    .map((a) => ({
      id: a.id,
      nombre: a.nombre,
      ruta: [a.padre_id !== null ? sector.get(a.padre_id) : null, a.grupo_id !== null ? grupo.get(a.grupo_id) : null].filter(Boolean).join(' › '),
      total: a.total,
      antes: previo ? (previo.get(a.id) ?? 0) : null,
    }))
    .sort((a, b) => b.total - a.total || a.nombre.localeCompare(b.nombre, 'es'));
}

/** Change against the previous period: "↑ 21%", "nuevo", or null when it cannot be told */
export function cambioNodo(n: { total: number; antes: number | null }): { texto: string; sentido: 'sube' | 'baja' | 'igual' } | null {
  if (n.antes === null) return null;
  if (n.antes === 0) return { texto: 'nuevo', sentido: 'sube' };
  const p = Math.round(((n.total - n.antes) * 100) / n.antes);
  if (Math.abs(p) < 10) return { texto: p === 0 ? 'igual' : `${p > 0 ? '↑' : '↓'} ${Math.abs(p)}%`, sentido: 'igual' };
  return { texto: `${p > 0 ? '↑' : '↓'} ${Math.abs(p)}%`, sentido: p > 0 ? 'sube' : 'baja' };
}

/** Cases by weekday, Monday first (Sunday only when there was some) */
export function porDiaSemana(datos: DatosDia): { dia: string; total: number }[] {
  const totales = [0, 0, 0, 0, 0, 0, 0];
  for (const [fecha, total] of datos) totales[(deIso(fecha).getDay() + 6) % 7] += total;
  const nombres = ['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá', 'Do'];
  return nombres.map((dia, i) => ({ dia, total: totales[i] })).filter((d, i) => i < 6 || d.total > 0);
}

/** Cases per week (weeks start on Monday), oldest first */
export function porSemana(datos: DatosDia): { desde: string; total: number }[] {
  const semanas = new Map<string, number>();
  for (const [fecha, total] of datos) {
    const lunes = sumarDias(fecha, -((deIso(fecha).getDay() + 6) % 7));
    semanas.set(lunes, (semanas.get(lunes) ?? 0) + total);
  }
  return [...semanas].sort(([a], [b]) => a.localeCompare(b)).map(([desde, total]) => ({ desde, total }));
}
