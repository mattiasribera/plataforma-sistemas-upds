import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { environment } from '../../../environments/environment';
import { ApiRaizService, ApiService } from '../../core/api.service';
import { fechaActual, horaActual } from '../../core/fechas';
import { InicioSoporteService, PresenciaEquipo, UsuarioPresencia } from '../../core/inicio-soporte.service';
import { EstadoVivoAmbiente, HorarioTurno, Ocupacion, Perfil, ReporteTurno, TurnoTrabajo } from '../../core/modelos';
import { OcupacionService } from '../../core/ocupacion.service';
import { OperacionService, turnoDeLaHora } from '../../core/operacion.service';
import { TURNOS_TICKET } from '../../core/tickets';
import { EstadoLaboratorio } from '../laboratorios/semaforo-laboratorio';
import { construirSalas } from './salas-ahora';

/** Labs semáforo + live occupancy: the protagonist refreshes every 30 s */
const CADA_LABS_MS = 30_000;
/** Today's figures, the team and the announcement */
const CADA_RESTO_MS = 60_000;
/** Today's occupations change rarely (new reservas, reubicaciones) */
const CADA_OCUPACIONES_MS = 5 * 60_000;
/** "hace N s" and the clock that decides "Libre hasta" */
const CADA_TIC_MS = 1_000;
/** Most pending closes read at once (the API caps `limite` at 200) */
const LIMITE_CIERRES = 200;

/** One figure of today; null value = the read failed (the card says so, never a guess) */
export interface CifraHoy {
  valor: number | null;
  /** The count hit the API limit: shown as "200+" */
  tope?: boolean;
}

/**
 * Data of the Centro de control (Jefe home). Only real data, all from existing endpoints:
 * semáforo `GET /tablero-laboratorios`, what runs now `GET /estado-ambientes`, today's
 * occupations `GET /ocupaciones`, Soporte attentions today `GET /api/atenciones/stats` (day range),
 * lab attentions today `GET /asignacion/atenciones`, pending closes `GET /reportes-turno`,
 * presence from `InicioSoporteService`, who is on the lab turno from
 * `GET /turnos-trabajo/estado`, `GET /auxiliares` and `GET /horarios-turno`. Polling pauses while the tab is
 * hidden and catches up as soon as it is visible again. Provided by the page.
 */
@Injectable()
export class CentroDatosService {
  private readonly api = inject(ApiService);
  private readonly ocupacion = inject(OcupacionService);
  private readonly operacion = inject(OperacionService);
  private readonly apiRaiz = inject(ApiRaizService);
  private readonly inicio = inject(InicioSoporteService);
  private readonly destroyRef = inject(DestroyRef);

  readonly hora = signal(horaActual(environment.zonaHoraria));
  private readonly fecha = signal(fechaActual(environment.zonaHoraria));
  /** Epoch ms, ticking every second while visible (drives "hace N s") */
  private readonly ahoraMs = signal(Date.now());

  private readonly tablero = signal<EstadoLaboratorio[] | null>(null);
  private readonly vivos = signal<EstadoVivoAmbiente[] | null>(null);
  private readonly ocupacionesHoy = signal<Ocupacion[] | null>(null);
  /** When the labs were last read successfully (epoch ms) */
  private readonly leidoEn = signal<number | null>(null);
  readonly errorLabs = signal(false);
  readonly cargandoLabs = signal(true);

  readonly atencionesSoporte = signal<CifraHoy | null>(null);
  readonly atencionesLab = signal<CifraHoy | null>(null);
  readonly cierresPendientes = signal<CifraHoy | null>(null);

  readonly yo = signal<UsuarioPresencia | null>(null);
  readonly equipo = signal<PresenciaEquipo | null>(null);

  /** Open lab work turno (null: none open; undefined: not read yet) */
  readonly turnoAbierto = signal<TurnoTrabajo | null | undefined>(undefined);
  private readonly horariosTurno = signal<HorarioTurno[]>([]);
  /** Active auxiliares and encargados with their usual turno (null until read) */
  private readonly personalLabs = signal<Perfil[] | null>(null);

  /** The lab turno running now: the open one, else the one the clock says */
  private readonly turnoLabs = computed(() => this.turnoAbierto()?.turno ?? turnoDeLaHora(this.horariosTurno(), this.hora()));
  /** "Tarde"; empty when the turno hours are unknown */
  readonly nombreTurnoLabs = computed(() => TURNOS_TICKET.find((t) => t.valor === this.turnoLabs())?.texto ?? '');
  /** Who has that turno as usual turno: the schedule, not attendance */
  readonly deTurno = computed(() => {
    const personal = this.personalLabs();
    if (!personal) return null;
    const turno = this.turnoLabs();
    return personal.filter((p) => p.turno_habitual === turno);
  });

  /** Tiles of "Laboratorios ahora"; null until the first tablero read */
  readonly salas = computed(() => {
    const tablero = this.tablero();
    return tablero ? construirSalas(tablero, this.vivos(), this.ocupacionesHoy(), this.hora()) : null;
  });

  /** Seconds since the last good labs read */
  readonly haceSegundos = computed(() => {
    const leido = this.leidoEn();
    return leido === null ? null : Math.max(0, Math.round((this.ahoraMs() - leido) / 1000));
  });

  /** PCs not operativa (mantenimiento, inactiva, baja), from the tablero */
  readonly pcsFueraDeServicio = computed<CifraHoy | null>(() => {
    const t = this.tablero();
    if (!t) return this.errorLabs() ? { valor: null } : null;
    return { valor: t.reduce((n, l) => n + l.total_pcs - l.pcs_operativas, 0) };
  });

  private iniciado = false;
  private ultimaLabs = 0;
  private ultimoResto = 0;
  private ultimasOcupaciones = 0;

  iniciar(): void {
    if (this.iniciado) return;
    this.iniciado = true;
    void this.leerLabs(true);
    void this.leerResto();
    const tic = setInterval(() => this.alTic(), CADA_TIC_MS);
    const alCambiarVisibilidad = () => {
      if (!document.hidden) this.alTic();
    };
    document.addEventListener('visibilitychange', alCambiarVisibilidad);
    this.destroyRef.onDestroy(() => {
      clearInterval(tic);
      document.removeEventListener('visibilitychange', alCambiarVisibilidad);
    });
  }

  /** Retry after a failed first read */
  reintentar(): void {
    void this.leerLabs(true);
  }

  /** One scheduler for everything: nothing runs while the tab is hidden */
  private alTic(): void {
    if (document.hidden) return;
    const ahora = Date.now();
    this.ahoraMs.set(ahora);
    this.hora.set(horaActual(environment.zonaHoraria));
    const fecha = fechaActual(environment.zonaHoraria);
    const cambioDia = fecha !== this.fecha();
    if (cambioDia) this.fecha.set(fecha);
    if (ahora - this.ultimaLabs >= CADA_LABS_MS) void this.leerLabs(cambioDia || ahora - this.ultimasOcupaciones >= CADA_OCUPACIONES_MS);
    if (ahora - this.ultimoResto >= CADA_RESTO_MS) void this.leerResto();
  }

  private async leerLabs(conOcupaciones: boolean): Promise<void> {
    this.ultimaLabs = Date.now();
    const hoy = this.fecha();
    if (conOcupaciones) this.ultimasOcupaciones = this.ultimaLabs;
    const [tablero, vivos, ocupaciones] = await Promise.allSettled([
      this.api.get<EstadoLaboratorio[]>('/tablero-laboratorios'),
      this.ocupacion.estadoAmbientes(),
      conOcupaciones ? this.ocupacion.ocupaciones(hoy, hoy) : Promise.resolve(null),
    ]);
    if (tablero.status === 'fulfilled') {
      this.tablero.set(tablero.value);
      this.leidoEn.set(Date.now());
      this.errorLabs.set(false);
    } else {
      // Keep the last good tiles; the live label turns into "sin conexión"
      this.errorLabs.set(true);
    }
    // A failed occupancy read clears the class line instead of showing a stale one
    this.vivos.set(vivos.status === 'fulfilled' ? vivos.value : null);
    if (ocupaciones.status === 'fulfilled') {
      if (ocupaciones.value) this.ocupacionesHoy.set(ocupaciones.value);
    } else {
      this.ocupacionesHoy.set(null);
      this.ultimasOcupaciones = 0;
    }
    this.cargandoLabs.set(false);
  }

  private async leerResto(): Promise<void> {
    this.ultimoResto = Date.now();
    const hoy = this.fecha();
    const [soporte, lab, cierres, yo, equipo, turnoTrabajo, personal, horarios] = await Promise.allSettled([
      this.apiRaiz.get<{ total: number }>('/atenciones/stats', rangoDelDia(hoy)),
      this.operacion.listarAtenciones({ desde: hoy, hasta: hoy }),
      this.operacion.listarCierres('pendiente', LIMITE_CIERRES),
      this.inicio.miEstado(),
      this.inicio.equipo(),
      this.api.get<{ abierto: TurnoTrabajo | null }>('/turnos-trabajo/estado'),
      this.operacion.listarEquipo(),
      this.api.get<HorarioTurno[]>('/horarios-turno'),
    ]);
    this.atencionesSoporte.set({ valor: soporte.status === 'fulfilled' ? soporte.value.total : null });
    this.atencionesLab.set({ valor: lab.status === 'fulfilled' ? lab.value.length : null });
    this.cierresPendientes.set(cifraConTope(cierres));
    if (yo.status === 'fulfilled') this.yo.set(yo.value);
    if (equipo.status === 'fulfilled') this.equipo.set(equipo.value);
    if (turnoTrabajo.status === 'fulfilled') this.turnoAbierto.set(turnoTrabajo.value.abierto);
    if (personal.status === 'fulfilled') this.personalLabs.set(personal.value);
    else if (!this.personalLabs()) this.personalLabs.set([]);
    if (horarios.status === 'fulfilled') this.horariosTurno.set(horarios.value);
  }
}

function cifraConTope(r: PromiseSettledResult<ReporteTurno[]>): CifraHoy {
  if (r.status !== 'fulfilled') return { valor: null };
  return { valor: r.value.length, tope: r.value.length >= LIMITE_CIERRES };
}

/** `/atenciones/stats` takes the range as day/month/year parts ('YYYY-MM-DD' → that single day) */
function rangoDelDia(fecha: string): Record<string, number> {
  const [anio, mes, dia] = fecha.split('-').map(Number);
  return { desde_dia: dia, desde_mes: mes, desde_anio: anio, hasta_dia: dia, hasta_mes: mes, hasta_anio: anio };
}
