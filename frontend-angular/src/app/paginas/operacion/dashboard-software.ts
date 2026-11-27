import type { FilaRanking } from '../../compartido/barras-ranking.component';
import { graficoBarras, GraficoListo } from '../../compartido/graficos/opciones-graficos';
import type { LicenciaSoftware, TipoSoftware } from '../../core/modelos';

/** `GET /dashboard/software` (horarios.fn_dashboard_software, migration 0058) */
export interface DashboardSoftware {
  kpis: {
    pedidos: number;
    instalaciones: number;
    actualizaciones: number;
    desinstalaciones: number;
    programas_distintos: number;
    /** Preventive jobs (one per lote) and the PCs they covered */
    preventivos: number;
    pcs_preventivo: number;
    correctivos: number;
    reparadas: number;
  };
  por_software: {
    id: number;
    nombre: string;
    tipo: TipoSoftware;
    licencia: LicenciaSoftware;
    pedidos: number;
    instalar: number;
    actualizar: number;
    desinstalar: number;
    labs: string[];
  }[];
  por_lab: { codigo: string; color: string; instalar: number; actualizar: number; desinstalar: number; pedidos: number }[];
  docentes: { nombre: string; pedidos: number }[];
}

export interface KpiSoftware {
  etiqueta: string;
  valor: number;
  nota: string;
}

const SERIES = [
  { clave: 'instalar', nombre: 'Instalar', color: 'var(--serie-1)' },
  { clave: 'actualizar', nombre: 'Actualizar', color: 'var(--serie-2)' },
  { clave: 'desinstalar', nombre: 'Desinstalar', color: 'var(--serie-3)' },
  { clave: 'pedidos', nombre: 'Pedidos', color: 'var(--serie-4)' },
] as const;

type Conteos = Record<(typeof SERIES)[number]['clave'], number>;

function plural(n: number, uno: string, varios: string): string {
  return `${n} ${n === 1 ? uno : varios}`;
}

/** KPI tiles: software movements first, then the maintenance totals */
export function kpisSoftware(d: DashboardSoftware): KpiSoftware[] {
  const k = d.kpis;
  return [
    { etiqueta: 'Instalaciones', valor: k.instalaciones, nota: '' },
    { etiqueta: 'Actualizaciones', valor: k.actualizaciones, nota: '' },
    { etiqueta: 'Desinstalaciones', valor: k.desinstalaciones, nota: '' },
    { etiqueta: 'Pedidos de docentes', valor: k.pedidos, nota: '' },
    { etiqueta: 'Programas distintos', valor: k.programas_distintos, nota: '' },
    { etiqueta: 'Preventivos', valor: k.preventivos, nota: plural(k.pcs_preventivo, 'PC', 'PCs') },
    { etiqueta: 'Correctivos', valor: k.correctivos, nota: plural(k.reparadas, 'reparada', 'reparadas') },
  ];
}

function grafico(categorias: string[], filas: Conteos[], encabezado: string, orientacion: 'vertical' | 'horizontal'): GraficoListo {
  return graficoBarras(
    { categorias, apiladas: true, series: SERIES.map((s) => ({ nombre: s.nombre, color: s.color, valores: filas.map((f) => f[s.clave]) })) },
    encabezado,
    orientacion,
    180,
  );
}

/** Programs with most movements (stacked by action), ISO images marked */
export function graficoProgramas(d: DashboardSoftware, limite = 12): GraficoListo {
  const top = d.por_software.slice(0, limite);
  return grafico(top.map((s) => (s.tipo === 'iso' ? `${s.nombre} (ISO)` : s.nombre)), top, 'Programa', 'horizontal');
}

/** Movements per lab (stacked by action) */
export function graficoLabs(d: DashboardSoftware): GraficoListo {
  return grafico(d.por_lab.map((l) => l.codigo), d.por_lab, 'Laboratorio', 'vertical');
}

/** Docentes who asked for the most installations (top 10 from the API) */
export function filasDocentes(d: DashboardSoftware): FilaRanking[] {
  return d.docentes.map((x) => ({ etiqueta: x.nombre, valor: x.pedidos }));
}

/** No program was installed, updated, removed or requested in the period */
export function sinMovimientos(d: DashboardSoftware): boolean {
  return d.por_software.length === 0;
}
