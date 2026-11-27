import { estiloEstado, EstiloEstado, TonoEstado, VARIABLE_TONO } from '../estado-chip.component';

/**
 * UPDS theme for ECharts (DESIGN.md §2–§3), built from the live CSS variables of
 * `styles.css`, so light and dark mode come from the same tokens as the rest of the
 * app. No hex values live here: every colour is read from `:root` (or `:root.oscuro`).
 *
 * ECharts draws on canvas and lightens/darkens colours for hover, so every value is
 * normalised to `rgb()` first (Tailwind stores many tokens as `oklch()`).
 */

/** Number of categorical series defined in `styles.css` (`--serie-1…6`) */
export const CANTIDAD_SERIES = 6;

const lienzo = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d', { willReadFrequently: true }) : null;
const cache = new Map<string, string>();

/** Any CSS colour (`#hex`, `oklch()`, `rgb()`…) as `rgb(r, g, b)` / `rgba()` */
export function normalizarColor(valor: string): string {
  if (!valor || !lienzo) return valor;
  const guardado = cache.get(valor);
  if (guardado) return guardado;
  lienzo.clearRect(0, 0, 1, 1);
  lienzo.fillStyle = '#000';
  lienzo.fillStyle = valor;
  lienzo.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = lienzo.getImageData(0, 0, 1, 1).data;
  const rgb = a === 255 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${(a / 255).toFixed(2)})`;
  cache.set(valor, rgb);
  return rgb;
}

/** Value of a theme variable (`--color-texto-2`) in the current mode, as rgb */
export function variableCss(nombre: string): string {
  const valor = getComputedStyle(document.documentElement).getPropertyValue(nombre).trim();
  return normalizarColor(valor);
}

/** Categorical palette in series order (`--serie-1…6`) */
export function paletaSeries(): string[] {
  return Array.from({ length: CANTIDAD_SERIES }, (_, i) => variableCss(`--serie-${i + 1}`));
}

/**
 * Colour of a domain state (`resuelto`, `pendiente`, `fuera_de_turno`…) from the
 * `ESTADOS_APP` map: the same hue as its chip dot.
 */
export function colorEstado(estado: string, mapa: Record<string, EstiloEstado> = {}): string {
  return variableCss(VARIABLE_TONO[estiloEstado(estado, mapa).tono]);
}

/**
 * Same colour as `colorEstado()` but as a `var(--…)` reference. Pages put these (and
 * `var(--serie-N)`) in their ECharts options; `app-grafico` resolves them with
 * `resolverVariables()` every time the light/dark mode changes, so page options never
 * hold stale colours.
 */
export function varEstado(estado: string, mapa: Record<string, EstiloEstado> = {}): string {
  return `var(${VARIABLE_TONO[estiloEstado(estado, mapa).tono]})`;
}

/** `var(--…)` of a chip tone, for series that are a tone but not a single state ("con retraso") */
export function varTono(tono: TonoEstado): string {
  return `var(${VARIABLE_TONO[tono]})`;
}

const VARIABLE = /^var\((--[\w-]+)\)$/;

/**
 * Copy of an ECharts option where every `var(--name)` string is replaced by its rgb value
 * in the current mode. Only plain objects and arrays are copied; functions (formatters)
 * and other values are kept as they are.
 */
export function resolverVariables<T>(valor: T): T {
  if (typeof valor === 'string') {
    const m = VARIABLE.exec(valor);
    return (m ? variableCss(m[1]) || valor : valor) as T;
  }
  if (Array.isArray(valor)) return valor.map((v) => resolverVariables(v)) as T;
  if (valor && typeof valor === 'object' && Object.getPrototypeOf(valor) === Object.prototype) {
    const copia: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(valor)) copia[k] = resolverVariables(v);
    return copia as T;
  }
  return valor;
}

/** Colours the theme and the wrapper need, resolved for the current mode */
export interface ColoresTema {
  superficie: string;
  texto: string;
  textoSecundario: string;
  borde: string;
  bordeControl: string;
  realce: string;
  series: string[];
  fuente: string;
}

export function coloresTema(): ColoresTema {
  return {
    superficie: variableCss('--color-superficie'),
    texto: variableCss('--color-texto'),
    textoSecundario: variableCss('--color-texto-2'),
    borde: variableCss('--color-borde'),
    bordeControl: variableCss('--color-borde-fuerte'),
    realce: variableCss('--color-superficie-3'),
    series: paletaSeries(),
    fuente: getComputedStyle(document.body).fontFamily || 'ui-sans-serif, system-ui, sans-serif',
  };
}

/** ECharts theme object (passed to `init()`); rebuilt when the mode changes */
export function crearTemaGraficos(c: ColoresTema = coloresTema()): Record<string, unknown> {
  const etiquetaEje = { color: c.textoSecundario, fontSize: 12 };
  return {
    color: c.series,
    backgroundColor: 'transparent',
    textStyle: { fontFamily: c.fuente, color: c.texto },
    legend: {
      icon: 'roundRect',
      itemWidth: 10,
      itemHeight: 10,
      itemGap: 14,
      textStyle: { color: c.textoSecundario, fontSize: 12 },
      pageTextStyle: { color: c.textoSecundario },
    },
    tooltip: {
      backgroundColor: c.superficie,
      borderColor: c.borde,
      borderWidth: 1,
      padding: [8, 12],
      textStyle: { color: c.texto, fontFamily: c.fuente, fontSize: 12 },
      extraCssText: 'border-radius: 8px; box-shadow: 0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1);',
      axisPointer: {
        lineStyle: { color: c.bordeControl },
        shadowStyle: { color: c.realce, opacity: 0.6 },
      },
    },
    categoryAxis: {
      axisLine: { show: true, lineStyle: { color: c.bordeControl } },
      axisTick: { show: false },
      axisLabel: etiquetaEje,
      splitLine: { show: false },
    },
    valueAxis: {
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: etiquetaEje,
      splitLine: { show: true, lineStyle: { color: c.borde } },
    },
    line: { symbol: 'circle', symbolSize: 6, lineStyle: { width: 2 }, smooth: false },
    bar: { barMaxWidth: 32 },
    pie: { itemStyle: { borderColor: c.superficie, borderWidth: 2 } },
    heatmap: { itemStyle: { borderColor: c.superficie, borderWidth: 2, borderRadius: 3 } },
    visualMap: { textStyle: { color: c.textoSecundario, fontSize: 12 } },
  };
}
