import { A11yModule } from '@angular/cdk/a11y';
import { Component, computed, DestroyRef, HostListener, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { environment } from '../../../environments/environment';
import { EstadoChipComponent } from '../../compartido/estado-chip.component';
import { EstadoVacioComponent } from '../../compartido/estado-vacio.component';
import { FechaPipe } from '../../compartido/fecha.pipe';
import { IconoComponent } from '../../compartido/icono.component';
import { AuthService } from '../../core/auth.service';
import { fechaActual, hhmm, horaActual } from '../../core/fechas';
import { MiTurno, MiTurnoService } from '../../core/mi-turno.service';
import { HorarioTurno, Ocupacion } from '../../core/modelos';
import { OcupacionService } from '../../core/ocupacion.service';
import { OperacionService } from '../../core/operacion.service';
import { TURNOS_TICKET } from '../../core/tickets';
import { ChecklistTurnoComponent } from './checklist-turno.component';
import { MiTurnoLabComponent, pendientesDe } from './mi-turno-lab.component';
import { PendientesTurnoComponent } from './pendientes-turno.component';
import { PrestamosTurnoComponent } from './prestamos-turno.component';
import { SuplenciasTurnoComponent } from './suplencias-turno.component';
import { chipSuplencia, etiquetaTurnoHoy } from '../../core/suplencias';
import { TurnoCodigo } from '../../core/modelos';
import { duracion, eventosDelTurno, faseTurno, minutoDe, minutoEnTurno, proximoEvento, RangoTurno } from './reloj-turno';
import { RelojTurnoComponent } from './reloj-turno.component';

/** Silent refresh while the tab is visible */
const REFRESCO_MS = 60_000;
/** The clock moves every 15 s */
const TIC_MS = 15_000;
/** Last stretch of the turno: the checklist suggests the cierre */
const MINUTOS_CIERRE = 60;

const NOMBRE_TURNO = Object.fromEntries(TURNOS_TICKET.map((t) => [t.valor, t.texto])) as Record<string, string>;
/** Phone layout (proposal C): under Tailwind's `md` */
const CONSULTA_MOVIL = '(max-width: 767.98px)';

/** What the phone's bottom sheet shows */
type HojaTurno = 'pendientes' | 'checklist' | 'agenda' | 'prestamos' | 'suplencias';
/** Heading id inside each sheet (its own component's h2), for aria-labelledby */
const TITULO_HOJA: Record<HojaTurno, string> = {
  pendientes: 'pendientes-turno-titulo', checklist: 'checklist-turno-titulo', agenda: 'agenda-turno-titulo',
  prestamos: 'prestamos-titulo', suplencias: 'suplencias-titulo',
};

/**
 * "Mi turno" (container, E2): the landing page of Auxiliar and Encargado. Protagonist: the shift
 * clock (time left, progress, "now" and the upcoming events of the turno) with "Lo próximo" and
 * the day's agenda. Below: the opening/closing checklist, "Pendientes y avisos" and one quiet card
 * per laboratory, plus "Préstamos" (open loans of every lab, lend and return). Real data only: `GET /mi-turno`, the turno hours of `GET /horarios-turno` when
 * the user has no turno of its own (the turno of the hour, A1), today's `GET /ocupaciones`.
 * Old data stays on screen while it refreshes.
 */
@Component({
  selector: 'app-mi-turno',
  imports: [A11yModule, RouterLink, EstadoChipComponent, EstadoVacioComponent, FechaPipe, IconoComponent, MiTurnoLabComponent,
    RelojTurnoComponent, ChecklistTurnoComponent, PendientesTurnoComponent, PrestamosTurnoComponent, SuplenciasTurnoComponent],
  host: { class: 'block pb-24 lg:pb-0' },
  template: `
    @if (movil()) {
      <!-- Phone (under 768px): clock on top, labs in a carousel, the rest in a bottom sheet -->
      <div class="mb-3 flex items-center gap-2">
        <h1 class="min-w-0 flex-1 truncate font-titulo text-[19px] font-bold text-texto">¡Hola{{ nombre() ? ', ' + nombre() : '' }}!</h1>
        @if (datos()) {
          <button type="button" class="chip min-h-9 px-3" [class]="porRevisar() ? 'bg-critico-fondo text-critico-texto' : 'bg-superficie-3 text-texto-2'"
                  (click)="abrirHoja('pendientes', $event)" aria-haspopup="dialog">
            @if (porRevisar()) { <span class="h-1.5 w-1.5 rounded-full bg-critico-punto" aria-hidden="true"></span> <span class="font-mono">{{ porRevisar() }}</span> pendientes } @else { Pendientes }
          </button>
        }
        <button type="button" class="btn-fantasma min-h-11 min-w-11" (click)="cargar()" [disabled]="cargando()" title="Actualizar" aria-label="Actualizar">
          <app-icono nombre="actualizar" [tamano]="16" [class.animate-spin]="cargando()" />
        </button>
      </div>
      <!-- Refresh with data on screen: the old data stays, a pill says it is updating -->
      <div class="pointer-events-none sticky top-2 z-20 -mb-7 flex h-7 justify-center" aria-live="polite">
        @if (cargando() && datos()) {
          <span class="flex items-center gap-1.5 rounded-full border border-borde bg-superficie px-3 py-1 text-[12px] text-texto-2 shadow-sombra-2" animate.enter="entra-fundido">
            <app-icono nombre="actualizar" [tamano]="12" class="animate-spin" /> Actualizando…
          </span>
        }
      </div>
    } @else {
    <div class="mb-3 flex items-center gap-3 sm:mb-4">
      <h1 class="min-w-0 flex-1 font-titulo text-[21px] font-bold text-texto sm:text-[23px]">
        ¡Hola{{ nombre() ? ', ' + nombre() : '' }}!
        @if (datos(); as d) { <span class="block text-[13.5px] font-medium text-texto-2 sm:ml-1 sm:inline">Buen turno · {{ d.fecha | fecha: 'larga' }}</span> }
      </h1>
      <button type="button" class="btn-fantasma min-h-11 min-w-11" (click)="cargar()" [disabled]="cargando()" title="Actualizar" aria-label="Actualizar">
        <app-icono nombre="actualizar" [tamano]="16" [class.animate-spin]="cargando()" />
      </button>
    </div>
    }

    @if (error()) {
      <div class="tarjeta mb-4 border-critico-punto/40 bg-critico-fondo p-4 text-sm text-critico-texto" role="alert">
        No se pudo cargar tu turno: {{ error() }}
        <button class="btn-secundario btn-sm ml-2 pointer-coarse:min-h-11" (click)="cargar()">Reintentar</button>
      </div>
    }

    @if (datos(); as d) {
      @if (movil()) {
        <section class="mb-4 grid grid-cols-[128px_minmax(0,1fr)] items-center gap-3 rounded-tarjeta bg-superficie py-3 pr-3 pl-2 shadow-sombra-1" aria-labelledby="turno-titulo-movil">
          @if (rango(); as r) {
            <app-reloj-turno class="w-[128px]" [compacto]="true" [rango]="r" [minuto]="minuto()" [eventos]="eventos()" [proximo]="proximo()" />
          } @else {
            <span class="grid aspect-square w-[128px] place-content-center text-center text-[12px] text-texto-3">Sin horario</span>
          }
          <div class="grid min-w-0 gap-1.5">
            <div>
              <h2 id="turno-titulo-movil" class="truncate font-titulo text-[16px] font-bold text-texto">Turno {{ nombreTurno() }}</h2>
              <p class="text-[12.5px] text-texto-2">
                @if (rango(); as r) { <span class="font-mono">{{ r.inicio }}–{{ r.fin }}</span> }
                @if (d.turno && chip(d.turno); as texto) { <span class="chip ml-1 bg-acento-suave text-acento-texto">{{ texto }}</span> }
              </p>
            </div>
            <div class="rounded-control bg-acento-suave px-2.5 py-2">
              @if (proximo(); as p) {
                <p class="text-[11.5px] font-semibold text-acento-texto">Lo próximo · {{ enCuanto(p.minuto) }}</p>
                <p class="text-[13.5px] leading-snug font-semibold text-texto"><span class="mr-1 font-mono text-acento-texto">{{ p.hora }}</span>{{ p.texto }}</p>
              } @else {
                <p class="text-[11.5px] font-semibold text-acento-texto">Lo próximo</p>
                <p class="text-[13px] text-texto-2">{{ fase() === 'despues' ? 'Tu turno ya terminó.' : 'No hay más eventos.' }}</p>
              }
            </div>
          </div>
          @if (d.turnos.length > 1) {
            <div class="col-span-2 flex flex-wrap gap-1 rounded-control bg-superficie-3 p-1" role="group" aria-label="Tus turnos de hoy">
              @for (t of d.turnos; track t.turno) {
                <button type="button" class="min-h-10 flex-1 rounded-[8px] px-2 text-[13px] font-medium transition"
                        [class]="d.turno?.codigo === t.turno ? 'bg-superficie text-acento-texto shadow-sombra-1' : 'text-texto-2'"
                        [attr.aria-pressed]="d.turno?.codigo === t.turno" (click)="verTurno(t.turno)">
                  {{ etiquetaTurno(t) }}@if (t.turno === d.turno_activo) { <span class="text-texto-3"> · ahora</span> }
                </button>
              }
            </div>
          }
          @if (d.cierre; as c) {
            <p class="col-span-2 flex items-center gap-2 text-[13px] text-texto-2">Cierre de turno enviado <app-estado-chip [estado]="c.estado" /></p>
          } @else if (auth.puedeCerrarTurno() && fase() !== 'antes') {
            <a class="btn-secundario col-span-2 min-h-11 justify-center" routerLink="/turno" [queryParams]="{ turno: d.turno_referencia }"><app-icono nombre="cierre" [tamano]="16" /> Cerrar turno</a>
          }
        </section>

        <div class="mb-2 flex items-baseline gap-2">
          <h2 class="font-titulo text-[16px] font-bold text-texto">Tus laboratorios</h2>
          <span class="ml-auto text-[12.5px] text-texto-3"><span class="font-mono">{{ abiertos() }}</span> de <span class="font-mono">{{ d.labs.length }}</span> abiertos</span>
        </div>
        @if (d.labs.length) {
          <div #carrusel class="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
               (scroll)="alDeslizar(carrusel)" aria-label="Tus laboratorios (desliza para ver los demás)" role="region">
            @for (b of labsOrdenados(); track b.id) {
              <app-mi-turno-lab class="shrink-0 snap-center" [class]="d.labs.length > 1 ? 'w-[86%]' : 'w-full'" [bloque]="b" />
            }
          </div>
          @if (d.labs.length > 1) {
            <div class="mb-4 flex justify-center gap-1.5" aria-hidden="true">
              @for (b of labsOrdenados(); track b.id; let i = $index) {
                <span class="h-1.5 rounded-full transition-all" [class]="i === labVisible() ? 'w-4 bg-acento' : 'w-1.5 bg-borde-fuerte'"></span>
              }
            </div>
          }
        } @else {
          <app-estado-vacio class="tarjeta mb-4" icono="laboratorio" titulo="No hay laboratorios activos"
                            descripcion="Cuando el jefe registre laboratorios, aparecerán aquí." />
        }

        <!-- The rest of the turno, one tap away (opens in the sheet) -->
        <div class="grid grid-cols-2 gap-2.5">
          @if (auth.puedeOperar() && d.labs.length) {
            <button type="button" class="tarjeta flex min-h-14 items-center gap-2.5 px-3 text-left" (click)="abrirHoja('checklist', $event)" aria-haspopup="dialog">
              <app-icono nombre="historial" [tamano]="18" class="text-acento-texto" />
              <span class="min-w-0"><span class="block text-[13.5px] font-semibold text-texto">Checklist</span><span class="block truncate text-[12px] text-texto-3">De {{ tipoSugerido() }}</span></span>
            </button>
          }
          <button type="button" class="tarjeta flex min-h-14 items-center gap-2.5 px-3 text-left" (click)="abrirHoja('agenda', $event)" aria-haspopup="dialog">
            <app-icono nombre="calendario" [tamano]="18" class="text-acento-texto" />
            <span class="min-w-0"><span class="block text-[13.5px] font-semibold text-texto">Agenda</span><span class="block text-[12px] text-texto-3"><span class="font-mono">{{ eventos().length }}</span> eventos hoy</span></span>
          </button>
          <button type="button" class="tarjeta flex min-h-14 items-center gap-2.5 px-3 text-left" (click)="abrirHoja('prestamos', $event)" aria-haspopup="dialog">
            <app-icono nombre="registros" [tamano]="18" class="text-acento-texto" />
            <span class="min-w-0"><span class="block text-[13.5px] font-semibold text-texto">Préstamos</span><span class="block text-[12px] text-texto-3"><span class="font-mono">{{ d.prestamos_abiertos.length }}</span> sin devolver</span></span>
          </button>
          <button type="button" class="tarjeta flex min-h-14 items-center gap-2.5 px-3 text-left" (click)="abrirHoja('suplencias', $event)" aria-haspopup="dialog">
            <app-icono nombre="ceder" [tamano]="18" class="text-acento-texto" />
            <span class="min-w-0"><span class="block text-[13.5px] font-semibold text-texto">Suplencias</span><span class="block text-[12px] text-texto-3">Pedir o cubrir</span></span>
          </button>
        </div>

        @if (hoja(); as h) {
          <div class="fixed inset-0 z-40 bg-black/40" animate.enter="entra-fundido" animate.leave="sale-fundido" (click)="cerrarHoja()" aria-hidden="true"></div>
          <section animate.enter="entra-hoja" animate.leave="sale-hoja"
                   class="fixed inset-x-0 bottom-0 z-50 max-h-[85dvh] overflow-y-auto rounded-t-[26px] bg-superficie px-4 pt-2.5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-sombra-3 [&>*>section]:p-0 [&>*>section]:shadow-none"
                   role="dialog" aria-modal="true" [attr.aria-labelledby]="TITULO_HOJA[h]" cdkTrapFocus [cdkTrapFocusAutoCapture]="true">
            <div class="mx-auto mb-1 h-[5px] w-10 rounded-full bg-borde-fuerte" aria-hidden="true"></div>
            <div class="mb-1 flex justify-end">
              <button type="button" class="btn-fantasma min-h-11 min-w-11 bg-superficie-3" (click)="cerrarHoja()" aria-label="Cerrar">
                <app-icono nombre="cerrar" [tamano]="18" />
              </button>
            </div>
            @switch (h) {
              @case ('pendientes') { <app-pendientes-turno [labs]="d.labs" /> }
              @case ('checklist') { <app-checklist-turno [labs]="d.labs" [fecha]="d.fecha" [turno]="d.turno_referencia" [tipoSugerido]="tipoSugerido()" (guardado)="cargar()" /> }
              @case ('prestamos') { <app-prestamos-turno [prestamos]="d.prestamos_abiertos" [labs]="d.labs" [puedeEditar]="auth.puedeOperar()" (cambiado)="cargar()" /> }
              @case ('suplencias') { <app-suplencias-turno [fecha]="d.fecha" [turnosHoy]="d.turnos" [perfilId]="d.perfil.id" [puedeEditar]="auth.puedeOperar()" /> }
              @case ('agenda') {
                <div>
                  <h2 id="agenda-turno-titulo" class="mb-2 font-titulo text-[17px] font-bold text-texto">Agenda del turno</h2>
                  @if (eventos().length) {
                    <ol class="grid gap-0.5">
                      @for (e of eventos(); track e.minuto + e.texto) {
                        <li class="grid grid-cols-[52px_minmax(0,1fr)] gap-3 py-1.5 text-sm" [class]="e.hecho || e.minuto <= minuto() ? 'text-texto-3' : 'text-texto-2'">
                          <time class="font-mono text-[13px] text-texto-3">{{ e.hora }}</time>
                          <span>@if (e.hecho) { <span class="font-bold text-ok-texto" aria-label="Hecho">✓ </span> }{{ e.texto }}@if (e.detalle) { <span class="text-texto-3"> · {{ e.detalle }}</span> }</span>
                        </li>
                      }
                    </ol>
                  } @else {
                    <p class="text-sm text-texto-3">No hay eventos en tu turno.</p>
                  }
                </div>
              }
            }
          </section>
        }
      } @else {
      <!-- Protagonist: the shift clock -->
      <section class="mb-4 grid items-center gap-5 rounded-tarjeta bg-superficie p-4 shadow-sombra-2 sm:p-6 lg:gap-8"
               [class]="rango() ? 'lg:grid-cols-[300px_minmax(0,1fr)]' : ''" aria-labelledby="turno-titulo">
        @if (rango(); as r) {
          <app-reloj-turno [rango]="r" [minuto]="minuto()" [eventos]="eventos()" [proximo]="proximo()" />
        }
        <div class="grid min-w-0 gap-4">
          <div>
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h2 id="turno-titulo" class="font-titulo text-[20px] font-bold text-texto">Turno {{ nombreTurno() }}</h2>
              @if (d.turno && chip(d.turno); as texto) { <span class="chip bg-acento-suave text-acento-texto">{{ texto }}</span> }
              @switch (fase()) {
                @case ('en_curso') { <span class="chip bg-ok-fondo text-ok-texto"><span class="h-1.5 w-1.5 rounded-full bg-ok-punto"></span>En horario</span> }
                @case ('antes') { <span class="chip bg-superficie-3 text-texto-2">Aún no empieza</span> }
                @case ('despues') { <span class="chip bg-superficie-3 text-texto-2">Fuera de horario</span> }
              }
            </div>
            <p class="mt-0.5 text-[13.5px] text-texto-2">
              @if (rango(); as r) { <span class="font-mono">{{ r.inicio }}–{{ r.fin }}</span> · }
              <span class="font-mono">{{ d.labs.length }}</span> laboratorios
            </p>
            @if (!d.turno) {
              <p class="mt-1 text-[13px] text-texto-3">No tienes turno asignado hoy: se usa el turno de la hora.</p>
            }
            @if (d.turnos.length > 1) {
              <div class="mt-3 inline-flex flex-wrap gap-1 rounded-control bg-superficie-3 p-1" role="group" aria-label="Tus turnos de hoy">
                @for (t of d.turnos; track t.turno) {
                  <button type="button" class="min-h-10 rounded-[8px] px-3 text-[13px] font-medium transition"
                          [class]="d.turno?.codigo === t.turno ? 'bg-superficie text-acento-texto shadow-sombra-1' : 'text-texto-2 hover:text-texto'"
                          [attr.aria-pressed]="d.turno?.codigo === t.turno" (click)="verTurno(t.turno)">
                    {{ etiquetaTurno(t) }}@if (t.turno === d.turno_activo) { <span class="text-texto-3"> · ahora</span> }
                    @if (t.origen === 'suplencia') { <span class="block text-[11px] font-normal text-texto-3">{{ chip(t) }}</span> }
                  </button>
                }
              </div>
            }
          </div>

          <div class="rounded-control bg-acento-suave px-4 py-3.5">
            @if (proximo(); as p) {
              <p class="text-[13px] font-semibold text-acento-texto">Lo próximo · {{ enCuanto(p.minuto) }}</p>
              <p class="mt-1 font-titulo text-[17px] leading-snug font-bold text-texto"><span class="mr-2 font-mono font-semibold text-acento-texto">{{ p.hora }}</span>{{ p.texto }}</p>
              @if (p.detalle) { <p class="mt-0.5 text-sm text-texto-2">{{ p.detalle }}</p> }
            } @else {
              <p class="text-[13px] font-semibold text-acento-texto">Lo próximo</p>
              <p class="mt-1 text-sm text-texto-2">{{ fase() === 'despues' ? 'Tu turno ya terminó.' : 'No hay más eventos en tu turno.' }}</p>
            }
          </div>

          @if (agenda().length) {
            <ol class="grid gap-0.5" aria-label="Tu agenda de hoy">
              @for (e of agenda(); track e.minuto + e.texto) {
                <li class="grid grid-cols-[52px_minmax(0,1fr)] gap-3 py-1 text-sm" [class]="e.hecho || e.minuto <= minuto() ? 'text-texto-3' : 'text-texto-2'">
                  <time class="font-mono text-[13px] text-texto-3">{{ e.hora }}</time>
                  <span>@if (e.hecho) { <span class="font-bold text-ok-texto" aria-label="Hecho">✓ </span> }{{ e.texto }}@if (e.detalle) { <span class="text-texto-3"> · {{ e.detalle }}</span> }</span>
                </li>
              }
            </ol>
          }

          <div class="flex flex-wrap gap-2.5">
            @if (d.cierre; as c) {
              <span class="inline-flex min-h-11 items-center gap-2 text-sm text-texto-2">Cierre de turno enviado <app-estado-chip [estado]="c.estado" /></span>
            } @else if (auth.puedeCerrarTurno()) {
              <a class="btn-secundario min-h-11 flex-1 justify-center sm:flex-none" routerLink="/turno" [queryParams]="{ turno: d.turno_referencia }"><app-icono nombre="cierre" [tamano]="16" /> Cerrar turno</a>
            }
            @if (auth.puedeOperar()) {
              <a class="btn-primario hidden min-h-11 lg:inline-flex" [routerLink]="['/atenciones']" [queryParams]="{ nuevo: 1 }"><app-icono nombre="agregar" [tamano]="16" /> Registrar atención</a>
            }
          </div>
        </div>
      </section>

      <div class="mb-6 grid items-start gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        @if (auth.puedeOperar() && d.labs.length) {
          <app-checklist-turno [labs]="d.labs" [fecha]="d.fecha" [turno]="d.turno_referencia" [tipoSugerido]="tipoSugerido()" (guardado)="cargar()" />
        }
        <div class="grid gap-4">
          <app-pendientes-turno [labs]="d.labs" />
          <app-prestamos-turno [prestamos]="d.prestamos_abiertos" [labs]="d.labs" [puedeEditar]="auth.puedeOperar()" (cambiado)="cargar()" />
        </div>
      </div>

      <app-suplencias-turno class="mb-6" [fecha]="d.fecha" [turnosHoy]="d.turnos" [perfilId]="d.perfil.id" [puedeEditar]="auth.puedeOperar()" />

      <div class="mb-3 flex items-baseline gap-3">
        <h2 class="font-titulo text-[17px] font-bold text-texto">Tus laboratorios</h2>
        <span class="text-[13px] text-texto-3"><span class="font-mono">{{ abiertos() }}</span> de <span class="font-mono">{{ d.labs.length }}</span> abiertos en este turno</span>
      </div>
      @if (d.labs.length) {
        <div class="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          @for (b of labsOrdenados(); track b.id) {
            <app-mi-turno-lab [bloque]="b" />
          }
        </div>
      } @else {
        <app-estado-vacio class="tarjeta" icono="laboratorio" titulo="No hay laboratorios activos"
                          descripcion="Cuando el jefe registre laboratorios, aparecerán aquí." />
      }
      }

      <!-- Phone: the main action within thumb reach (the host's bottom padding keeps content clear) -->
      @if (auth.puedeOperar()) {
        <a class="btn-primario fixed right-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-30 min-h-[52px] rounded-full px-5 text-[15px] shadow-sombra-3 lg:hidden"
           [routerLink]="['/atenciones']" [queryParams]="{ nuevo: 1 }">
          <app-icono nombre="agregar" [tamano]="18" /> Nueva atención
        </a>
      }
    } @else if (!error()) {
      @if (movil()) {
        <!-- First load on the phone: placeholders with the final shapes, so nothing jumps -->
        <div class="grid gap-3" role="status" aria-label="Cargando tu turno">
          <div class="grid grid-cols-[128px_minmax(0,1fr)] items-center gap-3 rounded-tarjeta bg-superficie py-3 pr-3 pl-2 shadow-sombra-1">
            <svg viewBox="-12 -12 324 324" class="w-[128px] animate-pulse" aria-hidden="true"><path [attr.d]="ARCO_VACIO" class="fill-none stroke-superficie-3" stroke-width="16" stroke-linecap="round" /></svg>
            <div class="grid gap-2"><span class="h-4 w-3/4 animate-pulse rounded bg-superficie-3"></span><span class="h-3 w-1/2 animate-pulse rounded bg-superficie-3"></span><span class="h-11 animate-pulse rounded-control bg-superficie-3"></span></div>
          </div>
          <span class="h-4 w-40 animate-pulse rounded bg-superficie-3"></span>
          <div class="grid w-[86%] gap-2.5 rounded-tarjeta bg-superficie p-4 shadow-sombra-1">
            <span class="h-4 w-1/3 animate-pulse rounded bg-superficie-3"></span>
            <span class="h-12 animate-pulse rounded-control bg-superficie-3"></span>
            <div class="grid grid-cols-2 gap-2"><span class="h-11 animate-pulse rounded-control bg-superficie-3"></span><span class="h-11 animate-pulse rounded-control bg-superficie-3"></span></div>
          </div>
          <div class="grid grid-cols-2 gap-2.5">
            @for (i of [1, 2, 3, 4]; track i) { <span class="h-14 animate-pulse rounded-tarjeta bg-superficie-3"></span> }
          </div>
        </div>
      } @else {
      <div class="flex h-40 items-center justify-center text-texto-3" role="status">
        <span class="mr-3 inline-flex gap-[3px]" aria-hidden="true"><i class="esfera"></i><i class="esfera esfera-verde"></i><i class="esfera esfera-azul"></i></span>
        Cargando tu turno…
      </div>
      }
    }
  `,
})
export class MiTurnoComponent implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly servicio = inject(MiTurnoService);
  private readonly operacion = inject(OperacionService);
  private readonly ocupacion = inject(OcupacionService);

  protected readonly datos = signal<MiTurno | null>(null);
  protected readonly cargando = signal(false);
  protected readonly error = signal('');
  private readonly horarios = signal<HorarioTurno[]>([]);
  /** Turno viewed with the switch of a double shift; null = the active one */
  private readonly turnoVisto = signal<TurnoCodigo | null>(null);
  protected readonly chip = chipSuplencia;
  /** Loads started; only the latest one writes its answer */
  private cargas = 0;
  protected readonly etiquetaTurno = etiquetaTurnoHoy;
  /** Today's occupations of every lab; null = the read failed (the clock falls back to class now/next) */
  private readonly ocupaciones = signal<Ocupacion[] | null>(null);
  /** 'HH:MM' now, campus time zone */
  private readonly hora = signal(horaActual(environment.zonaHoraria));

  /** Phone layout: clock on top, labs in a carousel, the rest in a bottom sheet */
  protected readonly movil = signal(typeof matchMedia === 'function' && matchMedia(CONSULTA_MOVIL).matches);
  /** Open bottom sheet (phone only) */
  protected readonly hoja = signal<HojaTurno | null>(null);
  protected readonly TITULO_HOJA = TITULO_HOJA;
  /** Empty clock track for the first-load placeholder (same arc as app-reloj-turno) */
  protected readonly ARCO_VACIO = 'M 66.56 233.44 A 118 118 0 1 1 233.44 233.44';
  /** Lab card centred in the carousel (the dots) */
  protected readonly labVisible = signal(0);
  /** Button that opened the sheet, to give the focus back */
  private abridor: HTMLElement | null = null;

  /** Now in minutes, on the turno's axis: after midnight a turno crossing it counts the next day (+24 h) */
  protected readonly minuto = computed(() => {
    const r = this.rango();
    return r ? minutoEnTurno(r, minutoDe(this.hora())) : minutoDe(this.hora());
  });

  protected readonly nombre = computed(() => {
    const n = this.datos()?.perfil.nombre_completo ?? this.auth.perfil()?.nombre_completo ?? '';
    return n.trim().split(/\s+/)[0] ?? '';
  });

  /** Own turno hours, or the hours of the turno of the hour (A1) from /horarios-turno */
  protected readonly rango = computed<RangoTurno | null>(() => {
    const d = this.datos();
    if (!d) return null;
    if (d.turno?.hora_inicio && d.turno.hora_fin) return { inicio: hhmm(d.turno.hora_inicio), fin: hhmm(d.turno.hora_fin) };
    const h = this.horarios().find((x) => x.turno === (d.turno?.codigo ?? d.turno_referencia));
    return h ? { inicio: hhmm(h.hora_inicio), fin: hhmm(h.hora_fin) } : null;
  });

  protected readonly nombreTurno = computed(() => {
    const d = this.datos();
    if (!d) return '';
    return (d.turno?.nombre ?? NOMBRE_TURNO[d.turno_referencia] ?? d.turno_referencia).toLowerCase();
  });

  protected readonly fase = computed(() => {
    const r = this.rango();
    return r ? faseTurno(r, this.minuto()) : null;
  });

  protected readonly eventos = computed(() => {
    const d = this.datos();
    const r = this.rango();
    if (!d || !r) return [];
    return eventosDelTurno(d.labs, this.ocupaciones(), r, { enviado: !!d.cierre, pendiente: this.auth.puedeCerrarTurno() });
  });

  protected readonly proximo = computed(() => proximoEvento(this.eventos(), this.minuto()));

  /** Agenda under "Lo próximo": what was done, then what comes (at most 6 rows) */
  protected readonly agenda = computed(() => {
    const p = this.proximo();
    const resto = this.eventos().filter((e) => e !== p);
    const hechos = resto.filter((e) => e.hecho).slice(-2);
    const vienen = resto.filter((e) => !e.hecho && e.minuto > this.minuto()).slice(0, 6 - hechos.length);
    return [...hechos, ...vienen].sort((a, b) => a.minuto - b.minuto);
  });

  /** Apertura first; the cierre once every lab is open or in the last hour of the turno */
  protected readonly tipoSugerido = computed<'apertura' | 'cierre'>(() => {
    const d = this.datos();
    const r = this.rango();
    if (!d) return 'apertura';
    if (d.labs.every((l) => l.apertura)) return 'cierre';
    if (r && this.fase() !== 'antes' && minutoDe(r.inicio) + duracion(r) - this.minuto() <= MINUTOS_CIERRE) return 'cierre';
    return 'apertura';
  });

  protected readonly abiertos = computed(() => (this.datos()?.labs ?? []).filter((b) => b.apertura).length);

  /** Same count as "Pendientes y avisos" (PCs, bajas, objects in custody) */
  protected readonly porRevisar = computed(() => (this.datos()?.labs ?? []).reduce((n, l) => n + pendientesDe(l), 0));

  /** Labs with something to review first, the rest in their own order */
  protected readonly labsOrdenados = computed(() =>
    [...(this.datos()?.labs ?? [])].sort((a, b) => Number(pendientesDe(b) > 0) - Number(pendientesDe(a) > 0)));

  constructor() {
    const refresco = setInterval(() => {
      if (document.visibilityState === 'visible') void this.cargar();
    }, REFRESCO_MS);
    const tic = setInterval(() => this.hora.set(horaActual(environment.zonaHoraria)), TIC_MS);
    const consulta = typeof matchMedia === 'function' ? matchMedia(CONSULTA_MOVIL) : null;
    const alCambiar = (e: MediaQueryListEvent) => {
      this.movil.set(e.matches);
      if (!e.matches) this.hoja.set(null);
    };
    consulta?.addEventListener('change', alCambiar);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(refresco);
      clearInterval(tic);
      consulta?.removeEventListener('change', alCambiar);
    });
  }

  protected abrirHoja(hoja: HojaTurno, evento: Event): void {
    this.abridor = evento.currentTarget as HTMLElement | null;
    this.hoja.set(hoja);
  }

  protected cerrarHoja(): void {
    if (this.hoja() === null) return;
    this.hoja.set(null);
    this.abridor?.focus({ preventScroll: true });
    this.abridor = null;
  }

  @HostListener('document:keydown.escape', ['$event'])
  protected alEscape(evento: Event): void {
    // A modal opened from inside the sheet (e.g. Préstamos) closes first
    if (evento.defaultPrevented || document.querySelector('[role="dialog"][aria-modal="true"] [role="dialog"]')) return;
    this.cerrarHoja();
  }

  /** Dots: the card closest to the carousel's centre */
  protected alDeslizar(carrusel: HTMLElement): void {
    const centro = carrusel.scrollLeft + carrusel.clientWidth / 2;
    let mejor = 0;
    let distancia = Infinity;
    [...carrusel.children].forEach((hijo, i) => {
      const h = hijo as HTMLElement;
      const d = Math.abs(h.offsetLeft + h.offsetWidth / 2 - centro);
      if (d < distancia) {
        distancia = d;
        mejor = i;
      }
    });
    if (mejor !== this.labVisible()) this.labVisible.set(mejor);
  }

  ngOnInit(): void {
    void this.cargar();
    this.operacion.cargarHorarios().then((l) => this.horarios.set(l)).catch(() => this.horarios.set([]));
  }

  /** "en 33 min" / "en 1 h 05 min" / "ahora" */
  protected enCuanto(minuto: number): string {
    const m = Math.max(0, Math.round(minuto - this.minuto()));
    if (m === 0) return 'ahora';
    if (m < 60) return `en ${m} min`;
    return `en ${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
  }

  protected verTurno(turno: TurnoCodigo): void {
    this.turnoVisto.set(turno === this.datos()?.turno_activo ? null : turno);
    void this.cargar(true);
  }

  protected async cargar(forzar = false): Promise<void> {
    if (this.cargando() && !forzar) return;
    const carga = ++this.cargas;
    this.cargando.set(true);
    this.hora.set(horaActual(environment.zonaHoraria));
    const hoy = fechaActual(environment.zonaHoraria);
    try {
      const [datos, ocupaciones] = await Promise.allSettled([this.servicio.cargar(this.turnoVisto()), this.ocupacion.ocupaciones(hoy, hoy)]);
      if (carga !== this.cargas) return; // a newer load (the turno switch) answers instead
      this.ocupaciones.set(ocupaciones.status === 'fulfilled' ? ocupaciones.value : null);
      if (datos.status === 'rejected') throw datos.reason;
      this.datos.set(datos.value);
      this.error.set('');
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : String(e));
    } finally {
      if (carga === this.cargas) this.cargando.set(false);
    }
  }
}
