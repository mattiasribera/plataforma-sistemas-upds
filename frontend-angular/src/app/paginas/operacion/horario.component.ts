import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { EstadoChipComponent } from '../../compartido/estado-chip.component';
import { AuthService } from '../../core/auth.service';
import { environment } from '../../../environments/environment';
import { fechaActual, fechaNumerica, fechaLarga, hhmm } from '../../core/fechas';
import { SabadosMes, TurnoCodigo, TurnoProgramado } from '../../core/modelos';
import { NotificacionesService } from '../../core/notificaciones.service';
import { OperacionService, turnosDeHoy } from '../../core/operacion.service';
import { MiSabado, MisSabadosComponent } from './mis-sabados.component';

const NOMBRE_TURNO: Record<TurnoCodigo, string> = { M: 'Mañana', MD: 'Mediodía', T: 'Tarde', N: 'Noche' };

/**
 * Horario del auxiliar (o del encargado, que también rota): su turno actual y
 * el próximo, con la fecha en que empieza, y los sábados que le tocan (con
 * quién comparte cada uno). Los turnos los programa el admin o el encargado.
 */
@Component({
  selector: 'app-horario',
  imports: [EstadoChipComponent, MisSabadosComponent],
  template: `
    <header class="mb-4">
      <h1 class="text-2xl font-bold">Mi horario</h1>
      <p class="mt-0.5 text-sm text-slate-600">Tu turno de hoy y el que te toca desde la fecha programada.</p>
    </header>

    @if (cargando()) {
      <p class="tarjeta py-10 text-center text-sm text-slate-500">Cargando…</p>
    } @else if (!auth.esAuxiliar() && !auth.esEncargado()) {
      <p class="tarjeta py-10 text-center text-sm text-slate-500">El horario de turnos es de los auxiliares.</p>
    } @else {
      <section class="grid gap-3 sm:grid-cols-2">
        <article class="tarjeta border-t-4 border-t-marca-600 p-5">
          <p class="text-xs font-semibold tracking-wide text-slate-500 uppercase">Turno actual</p>
          @if (horario().actual; as t) {
            <p class="mt-1 text-3xl font-bold text-marca-700">{{ nombre(t.turno) }}</p>
            <p class="mt-1 text-sm text-slate-600">{{ horarioDe(t.turno) }}</p>
            <p class="mt-2 text-xs text-slate-500">Desde el {{ fechaLarga(t.desde) }}</p>
          } @else {
            <p class="mt-1 text-lg font-semibold text-slate-500">Sin turno asignado</p>
          }
        </article>

        <article class="tarjeta border-t-4 border-t-amber-500 p-5">
          <p class="text-xs font-semibold tracking-wide text-slate-500 uppercase">Próximo turno</p>
          @if (horario().proximo; as t) {
            <p class="mt-1 text-3xl font-bold text-slate-800">{{ nombre(t.turno) }}</p>
            <p class="mt-1 text-sm text-slate-600">{{ horarioDe(t.turno) }}</p>
            <p class="mt-2 text-xs text-slate-500">A partir del {{ fechaLarga(t.desde) }}</p>
          } @else {
            <p class="mt-1 text-lg font-semibold text-slate-500">Aún no hay un cambio programado</p>
          }
        </article>
      </section>

      <section class="mt-6">
        <h2 class="mb-2 text-lg font-semibold">Historial de mis turnos</h2>
        <div class="tarjeta overflow-x-auto">
          <table class="tabla">
            <thead><tr><th>A partir del</th><th>Turno</th><th>Horario</th><th>Estado</th></tr></thead>
            <tbody>
              @for (t of misTurnos(); track t.id) {
                <tr>
                  <td class="font-medium">{{ fechaNumerica(t.desde) }}</td>
                  <td>{{ nombre(t.turno) }}</td>
                  <td class="text-sm text-slate-500">{{ horarioDe(t.turno) }}</td>
                  <td>
                    @if (t.id === horario().actual?.id) { <app-estado-chip estado="vigente" /> }
                    @else if (t.id === horario().proximo?.id) { <app-estado-chip estado="proximo" /> }
                    @else if (t.desde < hoy()) { <app-estado-chip estado="anterior" /> }
                  </td>
                </tr>
              } @empty {
                <tr><td colspan="4" class="py-6 text-center text-sm text-slate-500">Aún no tienes turnos programados.</td></tr>
              }
            </tbody>
          </table>
        </div>
      </section>

      <section class="mt-6">
        <h2 class="mb-1 text-lg font-semibold">Mis sábados</h2>
        <p class="mb-2 text-sm text-slate-600">En un sábado planificado vale ese turno y su horario, no el de lunes a viernes.</p>
        <app-mis-sabados [sabados]="misSabados()" [hoy]="hoy()" />
      </section>
    }
  `,
})
export class HorarioComponent implements OnInit {
  protected readonly auth = inject(AuthService);
  protected readonly op = inject(OperacionService);
  private readonly notificaciones = inject(NotificacionesService);

  protected readonly cargando = signal(true);
  private readonly programados = signal<TurnoProgramado[]>([]);
  /** Planner of this month and the next two (GET /sabados) */
  private readonly meses = signal<SabadosMes[]>([]);
  protected readonly hoy = signal(fechaActual(environment.zonaHoraria));
  protected readonly fechaNumerica = fechaNumerica;
  protected readonly fechaLarga = fechaLarga;

  /** Mis turnos (más reciente primero) */
  protected readonly misTurnos = computed(() => {
    const id = this.auth.perfil()?.id;
    return this.programados().filter((t) => t.perfil_id === id).sort((a, b) => b.desde.localeCompare(a.desde));
  });
  /** Turno vigente y próximo, según la fecha de hoy */
  protected readonly horario = computed(() => {
    const id = this.auth.perfil()?.id ?? '';
    return turnosDeHoy(this.programados(), id, this.hoy());
  });

  /** Saturdays from today on where I am in the plan, with teammates and that date's hours */
  protected readonly misSabados = computed<MiSabado[]>(() => {
    const id = this.auth.perfil()?.id;
    const lista: MiSabado[] = [];
    for (const s of this.meses().flatMap((m) => m.sabados)) {
      if (s.fecha < this.hoy() || !s.planificado) continue;
      const mio = s.turnos.find((t) => t.auxiliares.some((a) => a.id === id));
      if (!mio) continue;
      const companeros = s.turnos.flatMap((t) => t.auxiliares.filter((a) => a.id !== id)
        .map((a) => `${a.nombre_completo}${t.turno !== mio.turno ? ` (${NOMBRE_TURNO[t.turno]})` : ''}`));
      lista.push({
        fecha: s.fecha, turno: mio.turno, horario: `${hhmm(mio.hora_inicio)} – ${hhmm(mio.hora_fin)}`,
        companeros: companeros.join(', '), nota: s.nota,
      });
    }
    return lista.sort((a, b) => a.fecha.localeCompare(b.fecha));
  });

  ngOnInit(): void {
    void this.cargar();
  }

  private async cargar(): Promise<void> {
    try {
      const [anio, mes] = this.hoy().split('-').map(Number);
      const meses = [0, 1, 2].map((n) => ({ anio: anio + Math.floor((mes - 1 + n) / 12), mes: ((mes - 1 + n) % 12) + 1 }));
      const [programados, ...planes] = await Promise.all([
        this.op.listarTurnosProgramados(), ...meses.map((m) => this.op.listarSabados(m.anio, m.mes)), this.op.cargarHorarios(),
      ]);
      this.programados.set(programados as TurnoProgramado[]);
      this.meses.set(planes.filter((p): p is SabadosMes => !!p && 'sabados' in p));
    } catch (e) {
      this.notificaciones.error(e, 'No se cargó el horario');
    } finally {
      this.cargando.set(false);
    }
  }

  protected nombre(turno: TurnoCodigo): string {
    return NOMBRE_TURNO[turno];
  }

  /** '07:00 – 12:00' según los horarios configurados */
  protected horarioDe(turno: TurnoCodigo): string {
    const h = this.op.horarios().find((x) => x.turno === turno);
    return h ? `${hhmm(h.hora_inicio)} – ${hhmm(h.hora_fin)}` : '';
  }
}
