import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { IconoComponent } from '../../compartido/icono.component';
import { KpiComponent } from '../../compartido/kpi.component';
import { AuthService } from '../../core/auth.service';
import { PermisosService } from '../../core/permisos.service';
import { saludoDelDia } from '../../core/fechas';
import { EquipoPresenciaComponent } from '../soporte/equipo-presencia.component';
import { CentroDatosService, CifraHoy } from './centro-datos.service';
import { DeTurnoAhoraComponent } from './de-turno-ahora.component';
import { PublicarAnuncioComponent } from '../layout/publicar-anuncio.component';
import { ReporteSemanalComponent } from '../reportes/reporte-semanal.component';
import { LabsAhoraComponent } from './labs-ahora.component';

/** One KPI card: a real figure of today and the page that explains it */
interface TarjetaCifra {
  etiqueta: string;
  cifra: CifraHoy | null;
  ruta: string;
  nota: string;
  query?: Record<string, string>;
}

/** The two halves of the Jefe's home */
export type VistaCentro = 'soporte' | 'labs';

const VISTAS: readonly { valor: VistaCentro; texto: string; icono: string }[] = [
  { valor: 'soporte', texto: 'Soporte', icono: 'soporte' },
  { valor: 'labs', texto: 'Laboratorios', icono: 'laboratorio' },
];

/** Last view the Jefe used, remembered in this browser */
const CLAVE_VISTA = 'centro.vista';

function esVista(v: unknown): v is VistaCentro {
  return v === 'soporte' || v === 'labs';
}

function leerVistaGuardada(): VistaCentro | null {
  try {
    const v = localStorage.getItem(CLAVE_VISTA);
    return esVista(v) ? v : null;
  } catch {
    return null;
  }
}

/**
 * Centro de control (Jefe home), in two views picked under the greeting: Soporte (today's
 * Soporte figures, the team now, the network placeholder; the announcement is published from
 * the top bar megaphone) and Laboratorios
 * (the labs now, today's lab figures, who is on the lab turno, the weekly report). The view lives in `?vista=` (back button,
 * shareable) and the last one used is remembered. Urgent things of either view arrive at the
 * avisos bell. Every figure is real (see `CentroDatosService`); a failed read says so.
 */
@Component({
  selector: 'app-centro-control',
  imports: [RouterLink, IconoComponent, KpiComponent, LabsAhoraComponent, EquipoPresenciaComponent,
    ReporteSemanalComponent, DeTurnoAhoraComponent, PublicarAnuncioComponent],
  providers: [CentroDatosService],
  template: `
    <div class="mb-5 flex flex-wrap items-center gap-x-6 gap-y-3">
      <h1 class="min-w-0 font-titulo text-xl font-bold text-texto lg:text-2xl">{{ saludo() }}@if (nombre()) {, {{ nombre() }}}</h1>
      <div class="flex w-full rounded-[14px] border border-borde bg-superficie-3 p-1 sm:ml-auto sm:w-auto" role="tablist" aria-label="Vista del inicio">
        @for (v of vistas; track v.valor) {
          <button type="button" role="tab" class="inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-[11px] px-4 font-titulo text-[13.5px] font-semibold transition-colors duration-(--mov-rapido) sm:flex-none"
                  [id]="'tab-' + v.valor" [attr.aria-selected]="vista() === v.valor" [attr.aria-controls]="'vista-' + v.valor" [tabindex]="vista() === v.valor ? 0 : -1"
                  [class]="vista() === v.valor ? 'bg-superficie text-acento-texto shadow-sombra-1' : 'text-texto-2 hover:text-texto'"
                  (click)="elegir(v.valor)" (keydown)="teclear($event)">
            <app-icono [nombre]="v.icono" [tamano]="17" /> {{ v.texto }}
          </button>
        }
      </div>
    </div>

    @if (vista() === 'soporte') {
      <div id="vista-soporte" role="tabpanel" aria-labelledby="tab-soporte" class="entra-flotante">
        <!-- Phones: the top bar has no room for the megaphone -->
        @if (permisos.puedeEditar('soporte_gestion')) { <app-publicar-anuncio variante="boton" class="mb-4 lg:hidden" /> }
        <section class="grid grid-cols-2 gap-3" aria-label="Soporte hoy">
          @for (k of cifrasSoporte(); track k.etiqueta) {
            <a class="tarjeta p-4 text-left hover:border-borde-fuerte" [routerLink]="k.ruta" [queryParams]="k.query">
              <app-kpi [etiqueta]="k.etiqueta" [valor]="valor(k.cifra)" [nota]="k.cifra?.valor === null ? 'No se pudo leer' : k.nota" [enlace]="true" />
            </a>
          }
        </section>

        <section class="tarjeta mt-6 p-4" aria-labelledby="centro-equipo">
          <header class="mb-2 flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="centro-equipo" class="font-semibold">El equipo ahora</h2>
            <small class="text-xs text-texto-3">se actualiza solo</small>
          </header>
          @if (datos.equipo(); as equipo) {
            <app-equipo-presencia [presencia]="equipo" [compacto]="true" />
          } @else {
            <p class="text-sm text-texto-3">Cargando…</p>
          }
        </section>

        <div class="mt-6">
          <section class="tarjeta p-4" aria-labelledby="centro-red">
            <header class="mb-2 flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="centro-red" class="font-semibold">Red del campus</h2>
              <span class="rounded-full bg-superficie-3 px-2.5 py-0.5 text-xs font-semibold text-texto-2">Próximamente</span>
            </header>
            <p class="text-sm text-texto-2">Aquí verás el estado de la red cuando se conecte con los equipos de red del campus. Todavía no hay datos.</p>
          </section>
        </div>
      </div>
    } @else {
      <div id="vista-labs" role="tabpanel" aria-labelledby="tab-labs" class="entra-flotante">
        <app-labs-ahora [salas]="datos.salas()" [cargando]="datos.cargandoLabs()" [error]="datos.errorLabs()"
                        [hace]="datos.haceSegundos()" (reintentar)="datos.reintentar()" />

        <section class="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-3 [&>a:last-child:nth-child(odd)]:col-span-2 lg:[&>a:last-child:nth-child(odd)]:col-span-1" aria-label="Laboratorios hoy">
          @for (k of cifrasLabs(); track k.etiqueta) {
            <a class="tarjeta p-4 text-left hover:border-borde-fuerte" [routerLink]="k.ruta" [queryParams]="k.query">
              <app-kpi [etiqueta]="k.etiqueta" [valor]="valor(k.cifra)" [nota]="k.cifra?.valor === null ? 'No se pudo leer' : k.nota" [enlace]="true" />
            </a>
          }
        </section>

        <div class="mt-6 grid gap-4" [class]="permisos.reporteSemanal() ? 'lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]' : ''">
          <app-de-turno-ahora [abierto]="datos.turnoAbierto() ?? null" [nombreTurno]="datos.nombreTurnoLabs()"
                              [personas]="datos.turnoAbierto() === undefined ? null : datos.deTurno()" />
          @if (permisos.reporteSemanal()) {
            <section class="tarjeta p-4" aria-labelledby="centro-reporte">
              <h2 id="centro-reporte" class="font-semibold">Reporte semanal</h2>
              <p class="mb-3 mt-1 text-sm text-texto-2">Ocupación, operatividad de PCs, cesiones y tickets de los laboratorios, por semana o rango, en pantalla o en PDF.</p>
              <app-reporte-semanal />
            </section>
          }
        </div>

      </div>
    }
  `,
})
export class CentroControlComponent implements OnInit {
  protected readonly auth = inject(AuthService);
  protected readonly permisos = inject(PermisosService);
  protected readonly datos = inject(CentroDatosService);
  private readonly router = inject(Router);

  protected readonly vistas = VISTAS;
  /** `?vista=` (withComponentInputBinding) */
  readonly vistaParam = input<string | undefined>(undefined, { alias: 'vista' });
  private readonly vistaGuardada = signal<VistaCentro | null>(leerVistaGuardada());
  protected readonly vista = computed<VistaCentro>(() => {
    const param = this.vistaParam();
    return esVista(param) ? param : (this.vistaGuardada() ?? 'soporte');
  });

  protected readonly nombre = computed(() => (this.auth.perfil()?.nombre_completo ?? '').trim().split(/\s+/)[0] ?? '');
  protected readonly saludo = computed(() => saludoDelDia(this.datos.hora()));

  /** Técnicos and Jefes available now, out of the whole team list */
  private readonly disponibles = computed<CifraHoy | null>(() => {
    const equipo = this.datos.equipo();
    return equipo ? { valor: equipo.conteo.disponible } : null;
  });
  private readonly notaDisponibles = computed(() => {
    const equipo = this.datos.equipo();
    if (!equipo) return 'Técnicos en turno y libres';
    return `De ${equipo.tecnicos.length} en el equipo · ${equipo.conteo.ocupado} ${equipo.conteo.ocupado === 1 ? 'ocupado' : 'ocupados'}`;
  });

  protected readonly cifrasSoporte = computed<TarjetaCifra[]>(() => [
    { etiqueta: 'Atenciones de soporte hoy', cifra: this.datos.atencionesSoporte(), ruta: '/soporte/atenciones', nota: 'Registradas por el equipo de Soporte' },
    { etiqueta: 'Técnicos disponibles', cifra: this.disponibles(), ruta: '/soporte/horarios', nota: this.notaDisponibles() },
  ]);

  protected readonly cifrasLabs = computed<TarjetaCifra[]>(() => [
    { etiqueta: 'Atenciones de laboratorio hoy', cifra: this.datos.atencionesLab(), ruta: '/atenciones', nota: 'Tickets de los laboratorios' },
    { etiqueta: 'Cierres por validar', cifra: this.datos.cierresPendientes(), ruta: '/cierres', nota: 'Cierres de turno pendientes' },
    { etiqueta: 'PCs fuera de servicio', cifra: this.datos.pcsFueraDeServicio(), ruta: '/laboratorios', nota: 'En mantenimiento, inactivas o de baja' },
  ]);

  ngOnInit(): void {
    this.datos.iniciar();
    // Landing without ?vista= (sidebar "Inicio"): write the remembered view into the URL
    // without a new history entry, so "back" from the other view returns to this one
    if (!esVista(this.vistaParam())) {
      void this.router.navigate([], { queryParams: { vista: this.vista() }, queryParamsHandling: 'merge', replaceUrl: true });
    }
  }

  protected elegir(v: VistaCentro): void {
    if (v === this.vista()) return;
    this.vistaGuardada.set(v);
    try {
      localStorage.setItem(CLAVE_VISTA, v);
    } catch {
      // Private window or blocked storage: the view still changes, it is just not remembered
    }
    void this.router.navigate([], { queryParams: { vista: v }, queryParamsHandling: 'merge' });
  }

  /** Tabs pattern: arrows move between the two views */
  protected teclear(e: KeyboardEvent): void {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const i = VISTAS.findIndex((v) => v.valor === this.vista());
    const otra = VISTAS[(i + 1) % VISTAS.length].valor;
    this.elegir(otra);
    document.getElementById('tab-' + otra)?.focus();
  }

  protected valor(c: CifraHoy | null): string {
    if (!c) return '…';
    if (c.valor === null) return '—';
    return c.tope ? `${c.valor}+` : String(c.valor);
  }
}
