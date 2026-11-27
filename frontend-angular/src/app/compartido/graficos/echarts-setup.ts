/**
 * Tree-shaken ECharts build for `app-grafico`. This module is only loaded through
 * a dynamic `import()` (see `provideEchartsCore` in `grafico.component.ts`), so
 * ECharts lands in its own lazy chunk and never in the main bundle.
 *
 * Register here only what the screens use; anything else stays out of the build.
 *
 * Renderer: Canvas. The wrapper exports charts as PNG (`getDataURL({ type: 'png' })`),
 * which the SVG renderer cannot produce, and canvas keeps dense heatmaps (days × hours)
 * cheap to draw. Text stays accessible through the ECharts `aria` description and the
 * data-table fallback of the wrapper.
 */
import { init, registerLocale, use } from 'echarts/core';
import { BarChart, HeatmapChart, LineChart, PieChart, RadarChart, ScatterChart } from 'echarts/charts';
import { AriaComponent, GridComponent, LegendComponent, TooltipComponent, VisualMapComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import langES from 'echarts/lib/i18n/langES.js';

use([
  BarChart,
  LineChart,
  PieChart,
  HeatmapChart,
  ScatterChart,
  RadarChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  VisualMapComponent,
  AriaComponent,
  CanvasRenderer,
]);

/** Spanish month/day names and the automatic aria description ("Este es un gráfico…") */
registerLocale('ES', langES as Parameters<typeof registerLocale>[1]);

// ngx-echarts calls `init(dom, theme, opts)` on whatever this module exports
export { init };
