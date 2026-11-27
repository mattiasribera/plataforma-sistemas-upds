import { DecimalPipe } from '@angular/common';
import { Component, computed, input } from '@angular/core';
import { BarrasRankingComponent, FilaRanking } from '../../compartido/barras-ranking.component';
import { FechaPipe } from '../../compartido/fecha.pipe';
import { KpiComponent } from '../../compartido/kpi.component';
import { ReporteSemanal } from '../../core/reporte-semanal';
import { TIPOS_TICKET } from '../../core/tickets';
import { TipoAtencion } from '../../core/modelos';

/** Percentage bars of one lab list; a lab with no hours or PCs counts as 0 */
function filasPorcentaje(filas: readonly { codigo: string; porcentaje: number | null }[], extra: (i: number) => string): FilaRanking[] {
  return filas.map((f, i) => ({ etiqueta: f.codigo, valor: f.porcentaje ?? 0, extra: extra(i) }));
}

/**
 * The weekly lab report on screen (presentational): the same sections as the PDF —
 * occupation and PC operativity per lab, tickets, escalations to Soporte, cesiones and
 * reubicaciones — rendered from `GET /reportes/semanal`.
 */
@Component({
  selector: 'app-reporte-semanal-vista',
  imports: [KpiComponent, BarrasRankingComponent, FechaPipe, DecimalPipe],
  template: `
    @let r = reporte();
    <p class="text-sm text-texto-2">Del {{ r.desde | fecha }} al {{ r.hasta | fecha }}</p>

    <div class="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
      <div class="tarjeta p-4"><app-kpi etiqueta="Tickets" [valor]="r.tickets.total" /></div>
      <div class="tarjeta p-4"><app-kpi etiqueta="Resueltos" [valor]="r.tickets.resueltos" /></div>
      <div class="tarjeta p-4"><app-kpi etiqueta="Pendientes" [valor]="r.tickets.pendientes" /></div>
      <div class="tarjeta p-4">
        <app-kpi etiqueta="Escalados a Soporte" [valor]="r.escalaciones.total"
                 [nota]="r.escalaciones.resueltas + ' resueltos · ' + r.escalaciones.devueltas + ' devueltos'" />
      </div>
    </div>

    <div class="mt-4 grid gap-4 md:grid-cols-2">
      <section aria-labelledby="rs-ocupacion">
        <h3 id="rs-ocupacion" class="mb-2 text-sm font-semibold">Ocupación por laboratorio (%)</h3>
        <app-barras-ranking [filas]="ocupacion()" vacio="No hay laboratorios activos." />
      </section>
      <section aria-labelledby="rs-operatividad">
        <h3 id="rs-operatividad" class="mb-2 text-sm font-semibold">Operatividad de PCs (%)</h3>
        <app-barras-ranking [filas]="operatividad()" color="var(--serie-2)" vacio="No hay laboratorios activos." />
      </section>
    </div>

    @if (r.tickets.por_tipo.length) {
      <h3 class="mb-2 mt-4 text-sm font-semibold">Tickets por tipo</h3>
      <div class="superficie-lista">
        <table class="tabla tabla-lista">
          <thead><tr><th scope="col">Tipo</th><th scope="col" class="text-right">Total</th><th scope="col" class="text-right">Resueltos</th><th scope="col" class="text-right">Pendientes</th></tr></thead>
          <tbody>
            @for (t of r.tickets.por_tipo; track t.tipo) {
              <tr><td>{{ tipo(t.tipo) }}</td><td class="text-right tabular-nums">{{ t.total }}</td>
                <td class="text-right tabular-nums">{{ t.resueltos }}</td><td class="text-right tabular-nums">{{ t.pendientes }}</td></tr>
            }
          </tbody>
        </table>
      </div>
    }
    @if (r.tickets.top_fallas.length) {
      <h3 class="mb-2 mt-4 text-sm font-semibold">Fallas más frecuentes</h3>
      <app-barras-ranking [filas]="fallas()" color="var(--serie-3)" />
    }

    <h3 class="mb-2 mt-4 text-sm font-semibold">Cesiones</h3>
    @if (r.cesiones.length) {
      <div class="superficie-lista">
        <table class="tabla tabla-lista tabla-apilada">
          <thead><tr><th scope="col">Fecha y hora</th><th scope="col">Lab.</th><th scope="col">Materia</th><th scope="col">Cede</th><th scope="col">Recibe</th></tr></thead>
          <tbody>
            @for (c of r.cesiones; track $index) {
              <tr><td class="whitespace-nowrap">{{ c.fecha | fecha }} {{ c.hora_inicio }}–{{ c.hora_fin }}</td><td data-etiqueta="Lab.">{{ c.laboratorio || '—' }}</td>
                <td data-etiqueta="Materia">{{ c.materia }}</td><td data-etiqueta="Cede">{{ c.docente }}</td><td data-etiqueta="Recibe">{{ c.receptor }}</td></tr>
            }
          </tbody>
        </table>
      </div>
    } @else {
      <p class="text-sm text-texto-3">No hubo cesiones en el rango.</p>
    }

    <h3 class="mb-2 mt-4 text-sm font-semibold">Reubicaciones</h3>
    @if (r.reubicaciones.length) {
      <div class="superficie-lista">
        <table class="tabla tabla-lista tabla-apilada">
          <thead><tr><th scope="col">Fecha y hora</th><th scope="col">Materia</th><th scope="col">De</th><th scope="col">A</th><th scope="col">Motivo</th></tr></thead>
          <tbody>
            @for (u of r.reubicaciones; track $index) {
              <tr><td class="whitespace-nowrap">{{ u.fecha | fecha }} {{ u.hora_inicio }}–{{ u.hora_fin }}</td><td data-etiqueta="Materia">{{ u.materia }}</td>
                <td data-etiqueta="De">{{ u.origen || '—' }}</td><td data-etiqueta="A">{{ u.destino || u.aula_destino || 'Sin laboratorio' }}</td>
                <td data-etiqueta="Motivo">{{ u.motivo }}</td></tr>
            }
          </tbody>
        </table>
      </div>
    } @else {
      <p class="text-sm text-texto-3">No hubo reubicaciones en el rango.</p>
    }
    @if (r.ocupacion.length) {
      <p class="mt-3 text-xs text-texto-3">Horas disponibles por laboratorio: {{ r.ocupacion[0].horas_disponibles | number: '1.0-1' }} h (turnos de lunes a sábado, sin feriados).</p>
    }
  `,
})
export class ReporteSemanalVistaComponent {
  readonly reporte = input.required<ReporteSemanal>();

  protected readonly ocupacion = computed(() => {
    const filas = this.reporte().ocupacion;
    return filasPorcentaje(filas, (i) => `${filas[i].horas_ocupadas} h`);
  });
  protected readonly operatividad = computed(() => {
    const filas = this.reporte().operatividad;
    return filasPorcentaje(filas, (i) => `${filas[i].pcs} PCs`);
  });
  protected readonly fallas = computed<FilaRanking[]>(() => this.reporte().tickets.top_fallas.map((f) => ({ etiqueta: f.nombre, valor: f.total })));

  protected tipo(tipo: string): string {
    return TIPOS_TICKET[tipo as TipoAtencion]?.texto ?? tipo;
  }
}
