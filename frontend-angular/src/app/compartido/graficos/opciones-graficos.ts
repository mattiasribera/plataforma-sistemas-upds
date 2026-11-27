import type { EChartsCoreOption } from 'echarts/core';
import { numero } from '../graficos';
import { DatosTablaGrafico } from './grafico.component';

/**
 * Builders of the ECharts options used by the dashboards, so every bar, line and
 * heatmap shares the same layout, tooltip and number format. Type-only import of
 * ECharts: nothing here pulls ECharts into the page chunk.
 *
 * Colours are `var(--serie-N)` or `varEstado('…')`; `app-grafico` resolves them.
 */

/** One series: a value per category */
export interface SerieDatos {
  nombre: string;
  valores: number[];
  /** `var(--serie-N)` or `varEstado(...)`; empty = next colour of the theme palette */
  color?: string;
  /** Dashed line: a second cue besides the colour (lines only) */
  punteada?: boolean;
}

/** Extra tooltip rows that are not drawn (e.g. "Resolvió" in the ranking) */
export interface FilaExtra {
  nombre: string;
  valores: (string | number)[];
}

export interface ConfigCartesiano {
  /** Axis labels, one per data point */
  categorias: string[];
  series: SerieDatos[];
  /** Tooltip header per category (long date, full name); default = the category */
  titulos?: string[];
  /** Suffix of the values (' h') */
  unidad?: string;
  /** Stacks the series (bars) and adds a "Total" row to the tooltip */
  apiladas?: boolean;
  extras?: FilaExtra[];
}

/** Escapes text that goes into the HTML tooltip (names come from users) */
export function escapar(texto: string): string {
  return texto.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** 12.5 -> '12,5'; with unit ('12,5 h') */
export function valorConUnidad(v: number | string, unidad = ''): string {
  return typeof v === 'number' ? `${numero(v)}${unidad}` : v;
}

function marcador(color: string): string {
  return `<span style="display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:6px;background:${color}"></span>`;
}

function fila(izquierda: string, derecha: string): string {
  return `<div style="display:flex;justify-content:space-between;gap:16px;align-items:center"><span>${izquierda}</span><b style="font-variant-numeric:tabular-nums">${derecha}</b></div>`;
}

/** Axis tooltip shared by bars and lines: header, one row per series, extras and total */
function tooltipEje(c: ConfigCartesiano) {
  return {
    trigger: 'axis',
    confine: true,
    axisPointer: { type: 'shadow' },
    formatter: (params: unknown) => {
      const lista = (Array.isArray(params) ? params : [params]) as { dataIndex: number; seriesName: string; value: number; color: string }[];
      if (!lista.length) return '';
      const i = lista[0].dataIndex;
      const titulo = c.titulos?.[i] ?? c.categorias[i] ?? '';
      let html = `<div style="font-weight:600;margin-bottom:4px">${escapar(titulo)}</div>`;
      for (const p of lista) html += fila(`${marcador(p.color)}${escapar(p.seriesName)}`, valorConUnidad(p.value ?? 0, c.unidad));
      for (const e of c.extras ?? []) html += fila(escapar(e.nombre), escapar(String(e.valores[i] ?? '—')));
      if (c.apiladas && lista.length > 1) {
        const total = lista.reduce((s, p) => s + (Number(p.value) || 0), 0);
        html += `<div style="border-top:1px solid currentColor;opacity:.25;margin:4px 0"></div>${fila('Total', valorConUnidad(total, c.unidad))}`;
      }
      return html;
    },
  };
}

function leyenda(series: SerieDatos[]) {
  return series.length > 1 ? { show: true, top: 0, left: 0, type: 'scroll' } : { show: false };
}

/**
 * Bars. Vertical: categories on X (days, shifts). Horizontal: categories on Y, first on
 * top (rankings, long names), labels truncated to `anchoEtiqueta`.
 */
export function opcionesBarras(
  c: ConfigCartesiano,
  orientacion: 'vertical' | 'horizontal' = 'vertical',
  anchoEtiqueta = 140,
): EChartsCoreOption {
  const horizontal = orientacion === 'horizontal';
  const radio = horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0];
  const ejeCategorias = {
    type: 'category',
    data: c.categorias,
    ...(horizontal
      ? { inverse: true, axisLabel: { width: anchoEtiqueta, overflow: 'truncate' }, axisLine: { show: false } }
      : { axisLabel: { hideOverlap: true } }),
  };
  const ejeValores = { type: 'value', minInterval: 1, axisLabel: { formatter: (v: number) => valorConUnidad(v, c.unidad) } };
  const ultima = c.series.length - 1;
  return {
    legend: leyenda(c.series),
    tooltip: tooltipEje(c),
    grid: { left: 4, right: horizontal ? 24 : 8, top: c.series.length > 1 ? 36 : 12, bottom: 4, containLabel: true },
    xAxis: horizontal ? ejeValores : ejeCategorias,
    yAxis: horizontal ? ejeCategorias : ejeValores,
    series: c.series.map((s, i) => ({
      type: 'bar',
      name: s.nombre,
      data: s.valores,
      ...(c.apiladas ? { stack: 'total' } : {}),
      ...(horizontal ? { barMaxWidth: 18 } : {}),
      // Rounded end only on the outer segment of a stack
      itemStyle: { ...(s.color ? { color: s.color } : {}), borderRadius: !c.apiladas || i === ultima ? radio : 0 },
      emphasis: { focus: 'series' },
    })),
  };
}

/** Lines over time (days); dashed series keep a non-colour cue */
export function opcionesLineas(c: ConfigCartesiano): EChartsCoreOption {
  const muchos = c.categorias.length > 45;
  return {
    legend: leyenda(c.series),
    tooltip: { ...tooltipEje(c), axisPointer: { type: 'line' } },
    grid: { left: 4, right: 12, top: c.series.length > 1 ? 36 : 12, bottom: 4, containLabel: true },
    xAxis: { type: 'category', data: c.categorias, boundaryGap: false, axisLabel: { hideOverlap: true } },
    yAxis: { type: 'value', minInterval: 1, axisLabel: { formatter: (v: number) => valorConUnidad(v, c.unidad) } },
    series: c.series.map((s) => ({
      type: 'line',
      name: s.nombre,
      data: s.valores,
      showSymbol: !muchos,
      ...(s.color ? { itemStyle: { color: s.color } } : {}),
      lineStyle: { ...(s.color ? { color: s.color } : {}), type: s.punteada ? 'dashed' : 'solid' },
      emphasis: { focus: 'series' },
    })),
  };
}

export interface ConfigMapaCalor {
  /** Columns (weeks, hours) */
  x: string[];
  /** Rows (days of the week, shifts) */
  y: string[];
  /** [columna, fila, valor]; empty cells are simply not listed */
  celdas: [number, number, number][];
  /** Tooltip header of one cell */
  tituloCelda?: (x: number, y: number) => string;
  /** Name of the value in the tooltip ("Tickets") */
  nombreValor: string;
  unidad?: string;
  /** Writes the value inside each non-empty cell (small matrices) */
  numeros?: boolean;
}

/** Heatmap on a grid: one sequential hue from `superficie`-like tint to `--serie-1` */
export function opcionesMapaCalor(c: ConfigMapaCalor): EChartsCoreOption {
  const maximo = Math.max(1, ...c.celdas.map((v) => v[2]));
  return {
    tooltip: {
      trigger: 'item',
      confine: true,
      formatter: (p: { value: [number, number, number]; color: string }) => {
        const [x, y, v] = p.value;
        const titulo = c.tituloCelda?.(x, y) ?? `${c.y[y]} · ${c.x[x]}`;
        return `<div style="font-weight:600;margin-bottom:4px">${escapar(titulo)}</div>${fila(`${marcador(p.color)}${escapar(c.nombreValor)}`, valorConUnidad(v, c.unidad))}`;
      },
    },
    grid: { left: 4, right: 8, top: 8, bottom: 44, containLabel: true },
    xAxis: { type: 'category', data: c.x, splitArea: { show: false }, axisLine: { show: false }, axisLabel: { hideOverlap: true } },
    yAxis: { type: 'category', data: c.y, inverse: true, axisLine: { show: false } },
    visualMap: {
      min: 0,
      max: maximo,
      calculable: false,
      orient: 'horizontal',
      left: 'center',
      bottom: 0,
      itemHeight: 120,
      itemWidth: 10,
      text: [`${numero(maximo)}`, '0'],
      inRange: { color: ['var(--color-superficie-3)', 'var(--serie-1)'] },
    },
    series: [{
      type: 'heatmap', name: c.nombreValor, data: c.celdas,
      label: { show: !!c.numeros, fontSize: 11, color: 'var(--color-texto)', textBorderColor: 'var(--color-superficie)', textBorderWidth: 2, formatter: (p: { value: [number, number, number] }) => (p.value[2] ? numero(p.value[2]) : '') },
      emphasis: { itemStyle: { borderColor: 'var(--color-texto)', borderWidth: 1 } },
    }],
  };
}

/** Same data as a table for `app-grafico [datosTabla]` */
export function tablaGrafico(c: ConfigCartesiano, encabezado = ''): DatosTablaGrafico {
  return {
    columnas: [encabezado, ...c.series.map((s) => s.nombre), ...(c.extras ?? []).map((e) => e.nombre)],
    filas: c.categorias.map((cat, i) => [
      c.titulos?.[i] ?? cat,
      ...c.series.map((s) => valorConUnidad(s.valores[i] ?? 0, c.unidad)),
      ...(c.extras ?? []).map((e) => e.valores[i] ?? '—'),
    ]),
  };
}

/** Height for horizontal bars: one row per category, between `minimo` and `maximo` px */
export function altoHorizontal(filas: number, porFila = 30, minimo = 120, maximo = 640): number {
  return Math.min(maximo, Math.max(minimo, filas * porFila + 24));
}

/** Options + table of one chart, ready for `<app-grafico [opciones] [datosTabla]>` */
export interface GraficoListo {
  opciones: EChartsCoreOption;
  tabla: DatosTablaGrafico;
  /** Number of categories (to size horizontal bars) */
  filas: number;
}

export function graficoBarras(
  c: ConfigCartesiano,
  encabezado: string,
  orientacion: 'vertical' | 'horizontal' = 'vertical',
  anchoEtiqueta?: number,
): GraficoListo {
  return { opciones: opcionesBarras(c, orientacion, anchoEtiqueta), tabla: tablaGrafico(c, encabezado), filas: c.categorias.length };
}

export function graficoLineas(c: ConfigCartesiano, encabezado: string): GraficoListo {
  return { opciones: opcionesLineas(c), tabla: tablaGrafico(c, encabezado), filas: c.categorias.length };
}

/** Donut with the legend below; slices keep the palette order */
export function opcionesDona(etiquetas: string[], valores: number[], nombre: string): EChartsCoreOption {
  const total = valores.reduce((a, b) => a + b, 0);
  return {
    tooltip: {
      trigger: 'item',
      confine: true,
      formatter: (p: { name: string; value: number; color: string; percent: number }) =>
        `<div style="font-weight:600;margin-bottom:4px">${escapar(p.name)}</div>` +
        fila(`${marcador(p.color)}${escapar(nombre)}`, `${numero(p.value)} · ${numero(p.percent)}%`),
    },
    legend: { show: true, type: 'scroll', bottom: 0, left: 'center' },
    series: [{
      type: 'pie',
      name: nombre,
      radius: ['48%', '72%'],
      center: ['50%', '44%'],
      avoidLabelOverlap: true,
      label: { show: true, position: 'center', formatter: () => `${numero(total)}`, fontSize: 20, fontWeight: 700, color: 'var(--color-texto)' },
      labelLine: { show: false },
      emphasis: { scale: true, scaleSize: 4 },
      data: etiquetas.map((name, i) => ({ name, value: valores[i] ?? 0 })),
    }],
  };
}

/** One point of a scatter: x, y, name and an optional note for the tooltip */
export interface PuntoGrafico {
  x: number;
  y: number;
  nombre: string;
  nota?: string;
}

/** Scatter with named points (one per person) */
export function opcionesDispersion(puntos: PuntoGrafico[], ejeX: string, ejeY: string): EChartsCoreOption {
  return {
    tooltip: {
      trigger: 'item',
      confine: true,
      formatter: (p: { dataIndex: number; color: string }) => {
        const q = puntos[p.dataIndex];
        return `<div style="font-weight:600;margin-bottom:4px">${escapar(q.nombre)}</div>` +
          fila(escapar(ejeX), numero(q.x)) + fila(escapar(ejeY), numero(q.y)) + (q.nota ? `<div>${escapar(q.nota)}</div>` : '');
      },
    },
    // Room for the axis names (outside the labels)
    grid: { left: 36, right: 16, top: 16, bottom: 36, containLabel: true },
    xAxis: { type: 'value', name: ejeX, nameLocation: 'middle', nameGap: 28, minInterval: 1, splitLine: { show: true }, nameTextStyle: { color: 'var(--color-texto-2)' } },
    yAxis: { type: 'value', name: ejeY, nameLocation: 'middle', nameGap: 36, minInterval: 1, nameTextStyle: { color: 'var(--color-texto-2)' } },
    series: [{
      type: 'scatter',
      name: ejeY,
      symbolSize: 14,
      itemStyle: { color: 'var(--serie-1)', borderColor: 'var(--color-superficie)', borderWidth: 2 },
      data: puntos.map((q) => [q.x, q.y]),
    }],
  };
}

/** Radar of one profile (shared scale `maximo` so profiles compare) */
export function opcionesRadar(ejes: string[], valores: number[], maximo: number, nombre: string): EChartsCoreOption {
  return {
    tooltip: {
      trigger: 'item',
      confine: true,
      formatter: () => `<div style="font-weight:600;margin-bottom:4px">${escapar(nombre)}</div>` +
        ejes.map((e, i) => fila(escapar(e), numero(valores[i] ?? 0))).join(''),
    },
    radar: {
      indicator: ejes.map((name) => ({ name, max: maximo })),
      radius: '68%',
      splitNumber: 4,
      axisName: { color: 'var(--color-texto-2)', fontSize: 12 },
      splitLine: { lineStyle: { color: 'var(--color-borde)' } },
      splitArea: { show: false },
      axisLine: { lineStyle: { color: 'var(--color-borde)' } },
    },
    series: [{
      type: 'radar',
      name: nombre,
      symbolSize: 6,
      areaStyle: { opacity: 0.22 },
      itemStyle: { color: 'var(--serie-1)' },
      lineStyle: { color: 'var(--serie-1)', width: 2 },
      data: [{ value: valores, name: nombre }],
    }],
  };
}
