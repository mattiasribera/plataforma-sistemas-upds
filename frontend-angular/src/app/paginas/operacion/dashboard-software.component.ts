import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { BarrasRankingComponent } from '../../compartido/barras-ranking.component';
import { EsqueletoComponent } from '../../compartido/esqueleto.component';
import { EstadoErrorComponent } from '../../compartido/estado-error.component';
import { EstadoVacioComponent } from '../../compartido/estado-vacio.component';
import { FiltroFechasComponent } from '../../compartido/filtro-fechas.component';
import { GraficoComponent } from '../../compartido/graficos/grafico.component';
import { altoHorizontal } from '../../compartido/graficos/opciones-graficos';
import { KpiComponent } from '../../compartido/kpi.component';
import { RangoFechas } from '../../compartido/rango-fechas';
import { ApiService } from '../../core/api.service';
import { hoyIso } from '../../core/fechas';
import { DashboardSoftware, filasDocentes, graficoLabs, graficoProgramas, kpisSoftware, sinMovimientos } from './dashboard-software';

/** First day of the current month (La Paz) */
function inicioMes(): string {
  return `${hoyIso().slice(0, 7)}-01`;
}

/**
 * Software dashboard (container, B4): what was installed, updated or removed in the labs and
 * what the docentes asked for, from the catalogue programs named on lab tickets
 * (horarios.fn_dashboard_software). Jefe and Encargado (`equipo` or `software` editar).
 * Counts start with the catalogue picker: old free-text tickets are not counted.
 */
@Component({
  selector: 'app-dashboard-software',
  imports: [RouterLink, BarrasRankingComponent, EsqueletoComponent, EstadoErrorComponent, EstadoVacioComponent, FiltroFechasComponent, GraficoComponent, KpiComponent],
  template: `
    <header class="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div class="min-w-0">
        <h1 class="text-2xl font-bold">Software en laboratorios</h1>
        <p class="mt-0.5 text-sm text-texto-2">Instalaciones, actualizaciones y pedidos de docentes registrados con los programas del catálogo.
          <a routerLink="/software" class="toque inline-flex items-center text-acento-texto hover:underline">Ver catálogo</a></p>
      </div>
      <app-filtro-fechas [desde]="desde()" [hasta]="hasta()" (cambiar)="cambiar($event)" />
    </header>

    @if (datos(); as d) {
      <ul class="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7" aria-label="Indicadores">
        @for (k of kpis(); track k.etiqueta) {
          <li><app-kpi [etiqueta]="k.etiqueta" [valor]="k.valor" [nota]="k.nota" /></li>
        }
      </ul>
      @if (vacio()) {
        <app-estado-vacio class="tarjeta" icono="software" titulo="Sin movimientos de software en este periodo"
                          descripcion="Los datos empiezan con el selector de programas del catálogo en los tickets de Programas y en los pedidos de instalación de docentes. Los tickets antiguos con texto libre no se cuentan." />
      } @else {
        <app-grafico class="mb-4" titulo="Programas con más movimientos" subtitulo="Por acción; los pedidos son de docentes"
                     [opciones]="gProgramas().opciones" [datosTabla]="gProgramas().tabla" [alto]="altoProgramas()" />
        <div class="grid gap-4 lg:grid-cols-2">
          <app-grafico titulo="Por laboratorio" [opciones]="gLabs().opciones" [datosTabla]="gLabs().tabla" [alto]="260" />
          <section class="tarjeta p-4" aria-labelledby="ds-docentes">
            <h2 id="ds-docentes" class="mb-3 text-sm font-semibold text-texto">Docentes que más pidieron instalar</h2>
            <app-barras-ranking [filas]="docentes()" vacio="Ningún docente pidió instalar programas en este periodo." />
          </section>
        </div>
      }
    } @else if (error()) {
      <app-estado-error titulo="No se pudo cargar el dashboard de software" [mensaje]="error()" [ocupado]="cargando()" (reintentar)="cargar()" />
    } @else {
      <app-esqueleto forma="tarjetas" [cantidad]="4" etiqueta="Cargando el dashboard de software…" />
    }
  `,
})
export class DashboardSoftwareComponent implements OnInit {
  private readonly api = inject(ApiService);

  protected readonly desde = signal(inicioMes());
  protected readonly hasta = signal(hoyIso());
  protected readonly datos = signal<DashboardSoftware | null>(null);
  protected readonly cargando = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly kpis = computed(() => (this.datos() ? kpisSoftware(this.datos()!) : []));
  protected readonly vacio = computed(() => !this.datos() || sinMovimientos(this.datos()!));
  protected readonly gProgramas = computed(() => graficoProgramas(this.datos()!));
  protected readonly gLabs = computed(() => graficoLabs(this.datos()!));
  protected readonly docentes = computed(() => (this.datos() ? filasDocentes(this.datos()!) : []));
  protected readonly altoProgramas = computed(() => altoHorizontal(this.gProgramas().filas));

  ngOnInit(): void {
    void this.cargar();
  }

  protected cambiar(r: RangoFechas): void {
    this.desde.set(r.desde ?? inicioMes());
    this.hasta.set(r.hasta ?? r.desde ?? hoyIso());
    void this.cargar();
  }

  protected async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      this.datos.set(await this.api.get<DashboardSoftware>('/dashboard/software', { desde: this.desde(), hasta: this.hasta() }));
      this.error.set(null);
    } catch (e) {
      this.datos.set(null);
      this.error.set(e instanceof Error ? e.message : 'No se pudo cargar la información.');
    } finally {
      this.cargando.set(false);
    }
  }
}
