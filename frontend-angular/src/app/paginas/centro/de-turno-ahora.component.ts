import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { environment } from '../../../environments/environment';
import { NOMBRE_ROL, Perfil, TurnoTrabajo } from '../../core/modelos';

/** Opening time in La Paz, whatever the browser's zone */
const HORA_LA_PAZ = new Intl.DateTimeFormat('es', { timeZone: environment.zonaHoraria, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** "Diego Flores" -> "DF" */
function iniciales(nombre: string): string {
  return nombre.split(/\s+/).slice(0, 2).map((p) => p[0] ?? '').join('').toUpperCase();
}

/**
 * Centro de control, Laboratorios view (presentational): who opened the running lab turno and
 * the auxiliares and encargados whose usual turno is that one. The list is the schedule, not
 * attendance: only the opener is certain. `null` inputs mean "not read yet".
 */
@Component({
  selector: 'app-de-turno-ahora',
  imports: [RouterLink],
  template: `
    <section class="tarjeta h-full p-4" aria-labelledby="centro-de-turno">
      <header class="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="centro-de-turno" class="font-semibold">De turno ahora</h2>
        <a routerLink="/auxiliares" class="toque inline-flex items-center text-[13px] font-medium text-acento-texto hover:underline">Auxiliares</a>
      </header>
      @if (personas() === null) {
        <p class="text-sm text-texto-3">Cargando…</p>
      } @else {
        @if (abierto(); as t) {
          <p class="mb-2 flex items-center gap-2 rounded-control bg-ok-fondo px-3 py-2 text-[13px] text-ok-texto">
            <span class="h-2 w-2 shrink-0 rounded-full bg-ok-punto" aria-hidden="true"></span>
            <span>Turno {{ nombreTurno().toLowerCase() }} abierto por <b class="font-semibold">{{ t.apertura?.nombre_completo ?? 'alguien del equipo' }}</b> a las <span class="font-mono">{{ hora(t.abierto_en) }}</span></span>
          </p>
        } @else if (nombreTurno()) {
          <p class="mb-2 flex items-center gap-2 rounded-control bg-atencion-fondo px-3 py-2 text-[13px] text-atencion-texto">
            <span class="h-2 w-2 shrink-0 rounded-full bg-atencion-punto" aria-hidden="true"></span>
            Nadie abrió el turno {{ nombreTurno().toLowerCase() }} todavía
          </p>
        }
        @if (personas()!.length) {
          <ul class="m-0 grid list-none gap-x-6 p-0 sm:grid-cols-2">
            @for (p of personas(); track p.id) {
              <li class="flex min-w-0 items-center gap-3 border-b border-borde py-2 last:border-b-0">
                <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-superficie-3 font-titulo text-[11px] font-bold text-texto-2" aria-hidden="true">{{ iniciales(p.nombre_completo) }}</span>
                <span class="min-w-0">
                  <span class="block truncate text-sm font-medium text-texto">{{ p.nombre_completo }}</span>
                  <span class="block truncate text-xs text-texto-3">{{ nombreRol[p.rol] }}</span>
                </span>
              </li>
            }
          </ul>
          <p class="mt-2 text-xs text-texto-3">Según su turno habitual.</p>
        } @else {
          <p class="text-sm text-texto-3">Nadie tiene el turno {{ nombreTurno().toLowerCase() || 'de ahora' }} como turno habitual.</p>
        }
      }
    </section>
  `,
})
export class DeTurnoAhoraComponent {
  /** Open lab work turno, or null when none is open */
  readonly abierto = input<TurnoTrabajo | null>(null);
  /** "Tarde"; empty when the turno hours are unknown */
  readonly nombreTurno = input('');
  /** Auxiliares and encargados of that turno; null while loading */
  readonly personas = input<Perfil[] | null>(null);

  protected readonly nombreRol = NOMBRE_ROL;
  protected readonly iniciales = iniciales;

  protected hora(iso: string): string {
    const fecha = new Date(iso);
    return Number.isNaN(fecha.getTime()) ? '' : HORA_LA_PAZ.format(fecha);
  }
}
