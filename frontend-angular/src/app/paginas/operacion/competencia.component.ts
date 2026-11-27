import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { FechaPipe } from '../../compartido/fecha.pipe';
import { IconoComponent } from '../../compartido/icono.component';
import { ModalComponent } from '../../compartido/modal.component';
import { ApiService } from '../../core/api.service';
import {
  CABECERA_CSV_COMPETENCIA, Competencia, FilaRanking, filasCsvCompetencia, PeriodoCompetencia, TIPOS_COMPETENCIA, topeTickets, totalTickets,
  ultimoDelRanking,
} from '../../core/competencia';
import { ConfirmacionService } from '../../core/confirmacion.service';
import { descargarCsv } from '../../core/exportar';
import { NotificacionesService } from '../../core/notificaciones.service';
import { PermisosService } from '../../core/permisos.service';

/**
 * Competencia de auxiliares (upstream 0931c83 / c338b09), by period: each
 * meeting closes the running period, stores the full ranking and a new one
 * starts at 0; tickets are never deleted. Counts tickets (registered +
 * collaborated); opening / closing a lab counts 1. Seen with `desempeno` ver;
 * closing and undoing need `equipo` editar.
 */
@Component({
  selector: 'app-competencia',
  imports: [FormsModule, NgTemplateOutlet, RouterLink, FechaPipe, IconoComponent, ModalComponent],
  template: `
    <header class="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 class="text-2xl font-bold">Competencia</h1>
        <p class="mt-0.5 text-sm text-texto-2">
          Periodo en curso desde el <b>{{ desde() | fecha: 'fechaHora' }}</b>{{ periodos().length ? ' (última reunión)' : '' }} hasta hoy.
          En cada reunión se cierra y todos empiezan en 0. Abrir o cerrar un laboratorio cuenta como 1 ticket.
        </p>
      </div>
      <div class="flex flex-wrap gap-2">
        <a class="btn-secundario" routerLink="/desempeno"><app-icono nombre="desempeno" [tamano]="16" /> Desempeño</a>
        <button class="btn-secundario" (click)="exportar('periodo-en-curso', ranking())" [disabled]="!ranking().length"><app-icono nombre="descargar" [tamano]="16" /> Exportar</button>
        @if (puedeCerrar()) {
          <button class="btn-primario" (click)="cierre.set({ nota: '' })" [disabled]="!total()"><app-icono nombre="check" [tamano]="16" /> Cerrar periodo (reunión)</button>
        }
      </div>
    </header>

    @if (cargando()) {
      <p class="tarjeta py-10 text-center text-sm text-texto-3">Cargando…</p>
    } @else {
      <section class="mb-8">
        <ng-container *ngTemplateOutlet="tabla; context: { $implicit: ranking() }" />
      </section>

      <!-- HISTORIAL DE REUNIONES -->
      <section>
        <h2 class="mb-1 text-lg font-semibold">Historial de reuniones</h2>
        <p class="mb-2 text-sm text-texto-2">Cada periodo cerrado con su ranking completo, tal como quedó ese día.</p>
        <div class="space-y-2">
          @for (p of periodos(); track p.id; let primero = $first) {
            <article class="tarjeta">
              <button type="button" class="flex w-full flex-wrap items-center gap-x-4 gap-y-1 p-3 text-left" (click)="abierto.set(abierto() === p.id ? null : p.id)"
                      [attr.aria-expanded]="abierto() === p.id">
                <div class="min-w-48 flex-1">
                  <p class="font-semibold">Del {{ p.desde | fecha }} al {{ p.hasta | fecha }}</p>
                  <p class="text-xs text-texto-3">{{ p.nota || 'Sin nota' }}@if (p.autor) { · cerró {{ p.autor }} }</p>
                </div>
                @if (p.ranking[0]; as g) { <span class="text-sm">🥇 <b>{{ g.nombre }}</b> ({{ g.tickets }} tickets)</span> }
                @if (ultimo(p.ranking); as u) { <span class="text-sm text-critico-texto">Menos: {{ u.nombre }} ({{ u.tickets }} tickets)</span> }
                <app-icono [nombre]="abierto() === p.id ? 'arriba' : 'abajo'" [tamano]="16" class="text-texto-3" />
              </button>
              @if (abierto() === p.id) {
                <div class="border-t border-borde p-3">
                  <div class="mb-2 flex flex-wrap gap-2">
                    <button class="btn-secundario btn-sm" (click)="exportar('periodo-' + p.desde.slice(0, 10) + '-a-' + p.hasta.slice(0, 10), p.ranking)">
                      <app-icono nombre="descargar" [tamano]="14" /> Exportar
                    </button>
                    @if (primero && puedeCerrar()) {
                      <button class="btn-secundario btn-sm text-critico-texto" (click)="deshacer()" [disabled]="guardando()">
                        <app-icono nombre="restaurar" [tamano]="14" /> Deshacer este cierre
                      </button>
                    }
                  </div>
                  <ng-container *ngTemplateOutlet="tabla; context: { $implicit: p.ranking }" />
                </div>
              }
            </article>
          } @empty {
            <p class="tarjeta py-6 text-center text-sm text-texto-3">Aún no se cerró ningún periodo. Ciérralo el día de la reunión.</p>
          }
        </div>
      </section>
    }

    <!-- RANKING TABLE (running period and each closed period) -->
    <ng-template #tabla let-filas>
      <div class="superficie-lista overflow-x-auto">
        <table class="tabla tabla-lista">
          <thead>
            <tr>
              <th scope="col" class="w-10">#</th><th scope="col">Auxiliar</th><th scope="col" class="min-w-40">Tickets</th>
              <th scope="col" class="text-right">Registró</th><th scope="col" class="text-right">Colaboró</th>
              @for (t of tipos; track t.tipo) { <th scope="col" class="text-right text-xs" [title]="t.texto">{{ t.corto }}</th> }
              <th scope="col" class="text-right">Cierres turno</th><th scope="col" class="text-right">Retrasos</th>
            </tr>
          </thead>
          <tbody>
            @for (f of $any(filas); track f.id; let i = $index; let ultimaFila = $last) {
              <tr [class.bg-critico-fondo]="ultimaFila && $any(filas).length > 1">
                <td class="text-center font-bold" [class]="i < 3 && f.tickets ? 'text-lg' : 'text-texto-3'">{{ i < 3 && f.tickets ? medallas[i] : i + 1 }}</td>
                <td class="font-medium">{{ f.nombre }}</td>
                <td>
                  <span class="flex items-center gap-2">
                    <span class="h-3 rounded-full bg-acento" [style.width.%]="(f.tickets / tope($any(filas))) * 80"></span>
                    <b class="tabular-nums">{{ f.tickets }}</b>
                  </span>
                </td>
                <td class="text-right tabular-nums">{{ f.registrados }}</td>
                <td class="text-right tabular-nums">{{ f.colaboraciones }}</td>
                @for (t of tipos; track t.tipo) { <td class="text-right text-sm tabular-nums text-texto-2">{{ f.por_tipo[t.tipo] || '·' }}</td> }
                <td class="text-right tabular-nums">{{ f.cierres }}</td>
                <td class="text-right tabular-nums" [class.text-critico-texto]="f.retrasos">{{ f.retrasos }}</td>
              </tr>
            } @empty {
              <tr><td [attr.colspan]="tipos.length + 7" class="py-6 text-center text-sm text-texto-3">No hay auxiliares.</td></tr>
            }
          </tbody>
        </table>
      </div>
    </ng-template>

    <!-- CLOSE PERIOD -->
    <app-modal [abierto]="!!cierre()" titulo="Cerrar periodo (reunión)" (cerrar)="cierre.set(null)">
      @if (cierre(); as c) {
        <p class="mb-3 text-sm text-texto-2">
          Se guarda el ranking de {{ ranking().length }} auxiliares del {{ desde() | fecha }} a hoy
          @if (ranking()[0]; as g) { (ganador: <b>{{ g.nombre }}</b>, {{ g.tickets }} tickets) }
          y empieza un periodo nuevo en 0. Los tickets no se borran.
        </p>
        <label class="etiqueta" for="cierre-nota">Nota de la reunión <span class="font-normal text-texto-3">(opcional)</span></label>
        <textarea id="cierre-nota" class="campo" rows="2" maxlength="300" [(ngModel)]="c.nota" placeholder="Ej: reunión de octubre, se felicitó al ganador"></textarea>
      }
      <ng-container pie>
        <button class="btn-secundario" (click)="cierre.set(null)">Cancelar</button>
        <button class="btn-primario" (click)="cerrarPeriodo()" [disabled]="guardando()">{{ guardando() ? 'Cerrando…' : 'Cerrar periodo' }}</button>
      </ng-container>
    </app-modal>
  `,
})
export class CompetenciaComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly notificaciones = inject(NotificacionesService);
  private readonly confirmacion = inject(ConfirmacionService);
  private readonly permisos = inject(PermisosService);

  protected readonly tipos = TIPOS_COMPETENCIA;
  protected readonly medallas = ['🥇', '🥈', '🥉'];
  /** Closing / undoing a period needs equipo editar (Jefe and Encargado by default) */
  protected readonly puedeCerrar = computed(() => this.permisos.puedeEditar('equipo'));

  protected readonly cargando = signal(true);
  protected readonly guardando = signal(false);
  protected readonly desde = signal('');
  protected readonly ranking = signal<FilaRanking[]>([]);
  protected readonly periodos = signal<PeriodoCompetencia[]>([]);
  protected readonly total = computed(() => totalTickets(this.ranking()));
  /** Closed period shown open */
  protected readonly abierto = signal<number | null>(null);
  protected readonly cierre = signal<{ nota: string } | null>(null);

  ngOnInit(): void {
    void this.cargar();
  }

  private async cargar(): Promise<void> {
    try {
      const datos = await this.api.get<Competencia>('/competencia');
      this.desde.set(datos.desde);
      this.ranking.set(datos.ranking ?? []);
      this.periodos.set(datos.periodos ?? []);
    } catch (e) {
      this.notificaciones.error(e, 'No se cargó la competencia');
    } finally {
      this.cargando.set(false);
    }
  }

  protected tope(filas: FilaRanking[]): number {
    return topeTickets(filas);
  }

  protected ultimo(filas: FilaRanking[]): FilaRanking | null {
    return ultimoDelRanking(filas);
  }

  protected async cerrarPeriodo(): Promise<void> {
    const c = this.cierre();
    if (!c || this.guardando()) return;
    this.guardando.set(true);
    try {
      await this.api.post<{ id: number }>('/competencia/periodos', { nota: c.nota.trim() || null });
      this.cierre.set(null);
      this.notificaciones.exito('Periodo cerrado. Empieza uno nuevo en 0.');
      await this.cargar();
    } catch (e) {
      this.notificaciones.error(e, 'No se cerró el periodo');
    } finally {
      this.guardando.set(false);
    }
  }

  protected async deshacer(): Promise<void> {
    if (!(await this.confirmacion.pedir({ titulo: '¿Deshacer el último cierre?', mensaje: 'Ese periodo se vuelve a juntar con el periodo en curso.',
      aceptar: 'Sí, deshacer' }))) return;
    this.guardando.set(true);
    try {
      await this.api.delete('/competencia/periodos/ultimo');
      this.abierto.set(null);
      this.notificaciones.exito('Cierre deshecho.');
      await this.cargar();
    } catch (e) {
      this.notificaciones.error(e, 'No se deshizo');
    } finally {
      this.guardando.set(false);
    }
  }

  protected exportar(nombre: string, filas: FilaRanking[]): void {
    descargarCsv(`competencia-${nombre}.csv`, [...CABECERA_CSV_COMPETENCIA], filasCsvCompetencia(filas));
  }
}
