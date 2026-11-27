import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { environment } from '../../../environments/environment';
import { EstadoChipComponent } from '../../compartido/estado-chip.component';
import { FechaPipe } from '../../compartido/fecha.pipe';
import { fechaActual } from '../../core/fechas';
import { NOMBRE_TIPO, ProximosVencimientos, VencimientosService } from '../../core/vencimientos.service';
import { diasRestantes, ESTILOS_TRAMO, textoDias, tramoDe } from '../vencimientos/urgencia';

/**
 * Centro de control card: what expires in the next 30 days (first 5) and how many items
 * already expired. The page shows it only with the `vencimientos` module.
 */
@Component({
  selector: 'app-vencimientos-proximos',
  imports: [RouterLink, EstadoChipComponent, FechaPipe],
  template: `
    <section class="tarjeta p-4" aria-labelledby="centro-vencimientos">
      <header class="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="centro-vencimientos" class="font-semibold">Vencimientos</h2>
        <a routerLink="/vencimientos" class="toque inline-flex items-center text-[13px] font-medium text-acento-texto hover:underline">Ver todos</a>
      </header>
      @if (error()) {
        <p class="text-sm text-texto-3">No se pudieron leer los vencimientos.</p>
      } @else if (datos(); as d) {
        @if (d.conteo.vencido) {
          <a routerLink="/vencimientos" class="toque mb-2 flex items-center gap-2 text-sm">
            <app-estado-chip estado="vencido" [mapa]="estilos" [etiqueta]="d.conteo.vencido === 1 ? '1 vencido' : d.conteo.vencido + ' vencidos'" />
            <span class="text-texto-2">sin renovar ni archivar</span>
          </a>
        }
        @if (d.items.length) {
          <ul class="divide-y divide-borde">
            @for (v of d.items; track v.id) {
              <li class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 text-sm">
                <span class="min-w-0">
                  <span class="block truncate font-medium text-texto">{{ v.nombre }}</span>
                  <span class="text-[13px] text-texto-3">{{ nombreTipo[v.tipo] }}@if (v.proveedor) { · {{ v.proveedor }} } · <span class="font-mono">{{ v.fecha_vencimiento | fecha }}</span></span>
                </span>
                <app-estado-chip [estado]="tramo(v.fecha_vencimiento)" [mapa]="estilos" [etiqueta]="dias(v.fecha_vencimiento)" />
              </li>
            }
          </ul>
        } @else {
          <p class="text-sm text-texto-2">Nada vence en los próximos 30 días.</p>
        }
      } @else {
        <p class="text-sm text-texto-3">Cargando…</p>
      }
    </section>
  `,
})
export class VencimientosProximosComponent implements OnInit {
  private readonly servicio = inject(VencimientosService);

  protected readonly estilos = ESTILOS_TRAMO;
  protected readonly nombreTipo = NOMBRE_TIPO;
  protected readonly datos = signal<ProximosVencimientos | null>(null);
  protected readonly error = signal(false);
  private readonly hoy = computed(() => (this.datos(), fechaActual(environment.zonaHoraria)));

  ngOnInit(): void {
    this.servicio.proximos(30, 5).then((d) => this.datos.set(d)).catch(() => this.error.set(true));
  }

  protected tramo(fecha: string): string {
    return tramoDe(diasRestantes(fecha, this.hoy()));
  }

  protected dias(fecha: string): string {
    return textoDias(diasRestantes(fecha, this.hoy()));
  }
}
