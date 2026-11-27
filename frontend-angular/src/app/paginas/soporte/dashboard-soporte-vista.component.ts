import { Component, computed, input, output, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { BarrasRankingComponent, FilaRanking } from '../../compartido/barras-ranking.component';
import { GraficoComponent } from '../../compartido/graficos/grafico.component';
import { GraficoListo, graficoLineas, opcionesMapaCalor } from '../../compartido/graficos/opciones-graficos';
import { IconoComponent } from '../../compartido/icono.component';

import { DashboardSoporte } from '../../core/panel-soporte.service';
import { colorCategoria } from './catalogo-atencion';
import { FichaAreaSoporteComponent } from './ficha-area-soporte.component';
import {
  CeldaCalendario, DestinoHallazgo, OrdenEquipo, PeriodoDashboard, cantidadMeses, categoriaCorta, filasEquipo, hallazgos,
  cambioNodo, listaAreas, ordenarEquipo, rutaSpark, semanasCalendario, serieDiaria, totalHasta, variacion,
} from './dashboard-soporte-calculos';

/** A selected node of the drill-down */
export interface NodoElegido {
  id: number;
  nombre: string;
}

/** Drill-down state: sector › dependency › area (each optional, in that order) */
export interface AlcanceDashboard {
  padre: NodoElegido | null;
  grupo: NodoElegido | null;
  area: NodoElegido | null;
}

export type NivelAlcance = 'padre' | 'grupo' | 'area';

type Pestana = DestinoHallazgo;

const PESTANAS: readonly { clave: Pestana; texto: string }[] = [
  { clave: 'demanda', texto: 'Demanda' },
  { clave: 'areas', texto: 'Áreas' },
  { clave: 'equipo', texto: 'Equipo' },
];

const SIN_DATOS = 'Sin datos para este filtro';
const DIA_MS = 86_400_000;
const DIAS = ['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá', 'Do'];
const DIAS_LARGOS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** Spanish thousands separator and decimal comma */
function num(v: number): string {
  return Number(v).toLocaleString('es');
}

interface Variacion {
  texto: string;
  tono: 'neutro' | 'bien' | 'mal';
}

const TONO_VARIACION: Record<Variacion['tono'], string> = {
  neutro: 'bg-acento-suave text-acento-texto',
  bien: 'bg-ok-fondo text-ok-texto',
  mal: 'bg-critico-fondo text-critico-texto',
};

const TONO_HALLAZGO: Record<string, string> = {
  acento: 'bg-acento-suave text-acento-texto',
  violeta: 'bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300',
  turno: 'bg-orange-100 text-orange-800 dark:bg-orange-500/15 dark:text-orange-300',
};

/**
 * Soporte dashboard (presentational). Always on top: four numbers with their change against
 * the previous period and up to three automatic findings. Below, tabs: Demanda (calendar,
 * months, categories), Áreas (sector › dependency › area drill-down and its summary), Equipo
 * (one sortable table per technician, active ones first). Tapping a day of the calendar asks
 * the container for that day's attentions. Everything comes from GET /atenciones/dashboard
 * (the period and the previous one); the container owns the filters.
 */
@Component({
  selector: 'app-dashboard-soporte-vista',
  imports: [NgTemplateOutlet, FichaAreaSoporteComponent, BarrasRankingComponent, GraficoComponent, IconoComponent],
  template: `
    @let f = datos().ficha;
    @if (migas().length) {
      <div class="mb-3 flex flex-wrap items-center gap-2 text-[13px]" role="status">
        <span class="text-texto-3">Mostrando solo:</span>
        <span class="inline-flex items-center gap-1.5 rounded-full bg-acento-suave py-1 pr-1 pl-3 font-bold text-acento-texto">
          <app-icono nombre="filtro" [tamano]="13" />{{ rutaCompleta() }}
          <button type="button" class="toque grid h-6 w-6 place-items-center rounded-full hover:bg-acento hover:text-white" (click)="limpiar.emit()" aria-label="Quitar el filtro de área">
            <app-icono nombre="cerrar" [tamano]="13" />
          </button>
        </span>
        @if (migas().length > 1) {
          <button type="button" class="toque text-xs font-bold text-acento-texto hover:underline" (click)="quitar.emit(migas().at(-1)!.nivel)">Subir un nivel</button>
        }
      </div>
    }
    <!-- Numbers -->
    <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <div class="tarjeta relative min-w-0 overflow-hidden p-4">
        <p class="m-0 font-titulo text-xs font-bold text-texto-2">Atenciones</p>
        <p class="m-0 mt-1 font-titulo text-[28px] leading-tight font-extrabold tracking-tight tabular-nums">{{ numero(f.casos) }}</p>
        <ng-container *ngTemplateOutlet="cambio; context: { $implicit: cambioAtenciones() }" />
        <p class="m-0 mt-1 text-xs text-texto-3">{{ periodo().etiqueta }}</p>
        @if (spark()) {
          <svg class="pointer-events-none absolute top-9 right-3 hidden h-7 w-20 text-acento sm:block" viewBox="0 0 80 28" aria-hidden="true">
            <path [attr.d]="spark() + ' L80 28 L0 28Z'" fill="currentColor" opacity=".08" />
            <path [attr.d]="spark()" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        }
      </div>
      <div class="tarjeta min-w-0 p-4">
        <p class="m-0 font-titulo text-xs font-bold text-texto-2">Fuera de turno</p>
        <p class="m-0 mt-1 font-titulo text-[28px] leading-tight font-extrabold tracking-tight tabular-nums">
          {{ numero(f.fuera) }} <small class="font-titulo text-[13px] font-bold tracking-normal text-texto-3">{{ numero(f.fuera_pct) }}%</small>
        </p>
        <ng-container *ngTemplateOutlet="cambio; context: { $implicit: cambioFuera() }" />
        <p class="m-0 mt-1 text-xs text-texto-3">de las atenciones</p>
      </div>
      <div class="tarjeta min-w-0 p-4">
        <p class="m-0 font-titulo text-xs font-bold text-texto-2">Lo que más piden</p>
        <p class="m-0 mt-1 truncate font-titulo text-[28px] leading-tight font-extrabold tracking-tight">
          {{ corta(f.dominante) }} @if (f.dominante) { <small class="font-titulo text-[13px] font-bold tracking-normal text-texto-3">{{ numero(f.dominante_pct) }}%</small> }
        </p>
        <ng-container *ngTemplateOutlet="cambio; context: { $implicit: cambioDominante() }" />
        <p class="m-0 mt-1 truncate text-xs text-texto-3">{{ f.dominante ?? 'Sin atenciones' }}</p>
      </div>
      <div class="tarjeta min-w-0 p-4">
        <p class="m-0 font-titulo text-xs font-bold text-texto-2">Áreas atendidas</p>
        <p class="m-0 mt-1 font-titulo text-[28px] leading-tight font-extrabold tracking-tight tabular-nums">{{ areasAtendidas() }}</p>
        <ng-container *ngTemplateOutlet="cambio; context: { $implicit: cambioAreas() }" />
        <p class="m-0 mt-1 text-xs text-texto-3">distintas pidieron soporte</p>
      </div>
    </div>

    <ng-template #cambio let-c>
      @if (c) {
        <p class="m-0 flex flex-wrap items-center gap-x-1.5 text-xs text-texto-3">
          <span class="rounded-full px-2 py-px font-titulo text-[11px] font-bold" [class]="claseVariacion(c)">{{ c.texto }}</span>
          <span class="min-w-0 truncate">vs {{ periodo().etiquetaAnterior }}</span>
        </p>
      }
    </ng-template>

    <!-- Findings -->
    @if (hallazgos().length) {
      <div class="mt-3 flex snap-x snap-mandatory gap-3 overflow-x-auto pb-1 lg:grid lg:auto-cols-fr lg:grid-flow-col lg:overflow-visible lg:pb-0">
        @for (h of hallazgos(); track h.clave) {
          <div class="tarjeta flex w-[84%] shrink-0 snap-start items-start gap-3 p-3.5 sm:w-[46%] lg:w-auto">
            <span class="grid h-[30px] w-[30px] shrink-0 place-items-center rounded-[9px]" [class]="tonoHallazgo[h.tono]" aria-hidden="true">
              <app-icono [nombre]="h.icono" [tamano]="16" />
            </span>
            <div class="min-w-0">
              <p class="m-0 text-[13px] text-texto-2">
                @for (p of h.partes; track $index) {<span [class]="p.fuerte ? 'font-bold text-texto' : ''">{{ p.texto }}</span>}
              </p>
              <button type="button" class="toque mt-0.5 font-titulo text-xs font-bold text-acento-texto hover:underline" (click)="h.fecha ? verDia.emit(h.fecha) : irA(h.destino)">{{ h.enlace }} →</button>
            </div>
          </div>
        }
      </div>
    }

    <!-- Tabs -->
    <div class="mt-5 flex items-end gap-1 border-b border-borde" role="tablist" aria-label="Detalle del dashboard">
      @for (t of pestanas; track t.clave) {
        <button type="button" role="tab" [id]="'tab-' + t.clave" [attr.aria-selected]="pestana() === t.clave" [attr.aria-controls]="'panel-' + t.clave"
                [tabindex]="pestana() === t.clave ? 0 : -1" (click)="pestana.set(t.clave)" (keydown)="mover($event)"
                class="-mb-px flex items-center gap-1.5 border-b-[3px] px-3.5 py-2.5 font-titulo text-[13px] font-bold whitespace-nowrap transition-colors"
                [class]="pestana() === t.clave ? 'border-acento text-acento-texto' : 'border-transparent text-texto-3 hover:text-texto'">
          {{ t.texto }}
        </button>
      }
    </div>

    <div class="pt-4" role="tabpanel" [id]="'panel-' + pestana()" [attr.aria-labelledby]="'tab-' + pestana()">
      @switch (pestana()) {
        @case ('demanda') {
          <div class="grid gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] [&>*]:min-w-0">
            @if (mesCorto()) {
              <section class="tarjeta p-4">
                <h2 class="m-0 font-titulo text-sm font-bold">Atenciones por día</h2>
                <p class="m-0 mb-3 text-xs text-texto-3">Más oscuro = más atenciones · tocá un día para ver qué se hizo</p>
                <div class="grid grid-cols-7 gap-1 text-center" [attr.aria-label]="resumenCalendario()" role="group">
                  @for (d of dias; track d) { <span class="font-titulo text-[11px] font-bold text-texto-3" aria-hidden="true">{{ d }}</span> }
                  @for (s of semanas(); track $index) {
                    @for (c of s; track c.fecha) {
                      @if (c.valor) {
                        <button type="button" class="grid h-8 place-items-center rounded-md font-mono text-[11px] font-semibold transition-transform hover:scale-110 hover:shadow-md focus-visible:scale-110"
                                [style.background]="fondo(c)" [class]="textoCelda(c)" (click)="verDia.emit(c.fecha)"
                                [attr.aria-label]="etiquetaDia(c)" [attr.title]="etiquetaDia(c)">{{ c.dia }}</button>
                      } @else {
                        <span class="grid h-8 place-items-center rounded-md font-mono text-[11px] font-semibold" aria-hidden="true"
                              [style.background]="fondo(c)" [class]="textoCelda(c)">{{ c.fuera ? '' : c.dia }}</span>
                      }
                    }
                  }
                </div>
                <p class="m-0 mt-2 flex items-center gap-1 text-[11px] text-texto-3" aria-hidden="true">
                  menos @for (x of [15, 40, 65, 90]; track x) { <i class="inline-block h-2.5 w-3.5 rounded-sm" [style.background]="mezcla(x)"></i> } más
                </p>
              </section>
            } @else {
              <app-grafico titulo="Atenciones por día" subtitulo="Semanas × días · tocá un día para ver qué se hizo" [alto]="230" (clic)="clicCalendario($event.value)"
                           [opciones]="calendarioLargo().opciones" [datosTabla]="calendarioLargo().tabla" [sinDatos]="calendarioLargo().filas === 0" [textoVacio]="sinDatos" />
            }
            <app-grafico [titulo]="tituloEvolucion()" subtitulo="Atenciones por mes · tocá un punto para ver ese mes" [alto]="230" (clic)="clicMes($event.dataIndex)"
                         [opciones]="evolucion().opciones" [datosTabla]="evolucion().tabla" [sinDatos]="evolucion().filas === 0" [textoVacio]="sinDatos" />
          </div>
          <section class="tarjeta mt-4 p-4">
            <h2 class="m-0 font-titulo text-sm font-bold">Qué piden</h2>
            <p class="m-0 mb-3 text-xs text-texto-3">Categorías del período</p>
            <app-barras-ranking [filas]="categorias()" color="var(--serie-3)" [vacio]="sinDatos" />
          </section>
        }
        @case ('areas') {
          @if (areas().length) {
            <div class="grid gap-4 lg:grid-cols-[18rem_minmax(0,1fr)] [&>*]:min-w-0">
              <!-- Desktop: list with search -->
              <section class="tarjeta hidden flex-col p-2 lg:flex" aria-label="Áreas">
                <div class="flex items-baseline justify-between px-2.5 pt-2 pb-1">
                  <h2 class="m-0 font-titulo text-[11px] font-extrabold tracking-wide text-texto-3 uppercase">Áreas · {{ periodo().etiqueta }}</h2>
                  <span class="font-mono text-[11px] text-texto-3">{{ areas().length }}</span>
                </div>
                @if (areas().length > 8) {
                  <label class="sr-only" for="buscar-area">Buscar área</label>
                  <input id="buscar-area" type="search" class="campo mx-1 mb-1 !w-[calc(100%-0.5rem)] !py-1.5 !text-[13px]" placeholder="Buscar área"
                         [value]="buscarArea()" (input)="buscarArea.set($any($event.target).value)" />
                }
                <ul class="m-0 max-h-[34rem] list-none overflow-y-auto p-0" role="listbox" aria-label="Elegí un área">
                  @for (a of areasFiltradas(); track a.id) {
                    <li role="option" [attr.aria-selected]="a.id === elegida()?.id">
                      <button type="button" class="grid w-full grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-1 rounded-[10px] px-2.5 py-2 text-left transition-colors"
                              [class]="a.id === elegida()?.id ? 'bg-acento-suave shadow-[inset_3px_0_0_var(--color-acento)]' : 'hover:bg-superficie-2'" (click)="areaId.set(a.id)">
                        <b class="truncate text-[13px]">{{ a.nombre }}</b>
                        <span class="text-right font-mono text-[13px] font-bold">{{ a.total }}</span>
                        <span class="col-span-2 flex items-center gap-2">
                          <i class="block h-[5px] rounded-full bg-acento/70" [style.width.%]="(a.total / areas()[0].total) * 85"></i>
                          @if (conCambio() && cambioDe(a); as c) { <small class="font-titulo text-[10.5px] font-bold whitespace-nowrap" [class]="claseCambio(c.sentido)">{{ c.texto }}</small> }
                        </span>
                      </button>
                    </li>
                  } @empty {
                    <li class="px-3 py-4 text-center text-xs text-texto-3">Ningún área se llama así.</li>
                  }
                </ul>
              </section>

              <div class="min-w-0">
                <!-- Phone and tablet: chips that slide sideways -->
                <div class="mb-3 flex gap-1.5 overflow-x-auto pb-1 lg:hidden" role="listbox" aria-label="Elegí un área">
                  @for (a of areas(); track a.id) {
                    <button type="button" role="option" [attr.aria-selected]="a.id === elegida()?.id" (click)="areaId.set(a.id)"
                            class="toque shrink-0 rounded-full border px-3 py-1.5 text-[13px] whitespace-nowrap"
                            [class]="a.id === elegida()?.id ? 'border-acento bg-acento font-bold text-white' : 'border-borde bg-superficie text-texto-2'">
                      {{ a.nombre }} <small class="font-mono opacity-75">{{ a.total }}</small>
                    </button>
                  }
                </div>
                @if (elegida(); as a) {
                  <section class="tarjeta p-4 sm:p-5" aria-live="polite">
                    <app-ficha-area-soporte [area]="a" [meses]="periodo().actual" [conCambio]="conCambio()" [fueraEquipo]="datos().ficha.fuera_pct"
                                            (verSemana)="verSemana.emit({ desde: $event.desde, hasta: $event.hasta, rango: $event.rango, areaId: a.id, area: a.nombre })" />
                  </section>
                }
              </div>
            </div>
            @if (!conCambio() && anterior()) {
              <p class="m-0 mt-2 text-xs text-texto-3">El cambio de cada área se muestra cuando el período ya terminó (comparar medio mes con un mes entero engaña).</p>
            }
          } @else {
            <p class="tarjeta m-0 p-6 text-center text-sm text-texto-3">{{ sinDatos }}</p>
          }
        }
        @case ('equipo') {
          <section class="tarjeta overflow-hidden">
            @if (activos().length || inactivos().length) {
              <!-- Desktop: sortable table, active technicians first -->
              <div class="hidden overflow-x-auto md:block">
                <table class="w-full border-collapse text-[13px]">
                  <thead>
                    <tr class="border-b border-borde">
                      @for (c of columnas; track c.clave) {
                        <th scope="col" class="px-3 py-2 text-left font-titulo text-[11px] font-bold whitespace-nowrap text-texto-3" [class.text-right]="c.num"
                            [attr.aria-sort]="orden() === c.clave ? (c.clave === 'nombre' ? 'ascending' : 'descending') : null">
                          <button type="button" class="toque hover:text-texto" [class.text-acento-texto]="orden() === c.clave" (click)="orden.set(c.clave)">
                            {{ c.texto }} @if (orden() === c.clave) { <span aria-hidden="true">{{ c.clave === 'nombre' ? '↑' : '↓' }}</span> }
                          </button>
                        </th>
                      }
                      <th scope="col" class="px-3 py-2 text-left font-titulo text-[11px] font-bold whitespace-nowrap text-texto-3">Lo que más atiende</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (t of activos(); track t.id) { <ng-container *ngTemplateOutlet="filaTabla; context: { $implicit: t, baja: false }" /> }
                    @if (inactivos().length) {
                      <tr class="border-b border-borde bg-superficie-2">
                        <td colspan="5" class="px-3 py-1.5">
                          <button type="button" class="toque flex items-center gap-1.5 font-titulo text-xs font-bold text-texto-2 hover:text-texto"
                                  [attr.aria-expanded]="verInactivos()" (click)="verInactivos.set(!verInactivos())">
                            <app-icono [nombre]="verInactivos() ? 'arriba' : 'abajo'" [tamano]="14" />
                            {{ verInactivos() ? 'Ocultar' : 'Ver' }} {{ inactivos().length }} {{ inactivos().length === 1 ? 'técnico inactivo' : 'técnicos inactivos' }}
                            <span class="font-texto font-normal text-texto-3">· ya no están en el equipo</span>
                          </button>
                        </td>
                      </tr>
                      @if (verInactivos()) {
                        @for (t of inactivos(); track t.id) { <ng-container *ngTemplateOutlet="filaTabla; context: { $implicit: t, baja: true }" /> }
                      }
                    }
                  </tbody>
                </table>
              </div>
              <!-- Phone: one line per technician -->
              <ul class="m-0 list-none divide-y divide-borde p-0 px-4 md:hidden">
                @for (t of activos(); track t.id) { <ng-container *ngTemplateOutlet="filaLista; context: { $implicit: t, baja: false }" /> }
                @if (inactivos().length) {
                  <li class="py-2">
                    <button type="button" class="toque flex w-full items-center gap-1.5 font-titulo text-xs font-bold text-texto-2"
                            [attr.aria-expanded]="verInactivos()" (click)="verInactivos.set(!verInactivos())">
                      <app-icono [nombre]="verInactivos() ? 'arriba' : 'abajo'" [tamano]="14" />
                      {{ verInactivos() ? 'Ocultar' : 'Ver' }} {{ inactivos().length }} inactivos
                    </button>
                  </li>
                  @if (verInactivos()) {
                    @for (t of inactivos(); track t.id) { <ng-container *ngTemplateOutlet="filaLista; context: { $implicit: t, baja: true }" /> }
                  }
                }
              </ul>
            } @else {
              <p class="m-0 p-6 text-center text-sm text-texto-3">{{ sinDatos }}</p>
            }
          </section>

          <ng-template #filaTabla let-t let-baja="baja">
            <tr class="border-b border-borde last:border-0 hover:bg-superficie-2" [class.text-texto-2]="baja">
              <td class="px-3 py-2.5">
                <span class="flex items-center gap-2 font-bold whitespace-nowrap">
                  <span class="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-superficie-3 font-titulo text-[10.5px] text-texto-2" aria-hidden="true">{{ iniciales(t.nombre) }}</span>{{ t.nombre }}
                  @if (baja) { <span class="rounded-full bg-superficie-3 px-2 py-px font-texto text-[11px] font-semibold text-texto-3">De baja</span> }
                </span>
              </td>
              <td class="px-3 py-2.5">
                <span class="flex items-center justify-end gap-2">
                  <span class="h-2 w-24 overflow-hidden rounded-full bg-superficie-3" aria-hidden="true"><i class="block h-full rounded-full" [class]="baja ? 'bg-texto-3' : 'bg-acento'" [style.width.%]="(t.atenciones / maxEquipo()) * 100"></i></span>
                  <span class="w-8 text-right font-mono text-xs font-semibold">{{ t.atenciones }}</span>
                </span>
              </td>
              <td class="px-3 py-2.5 text-right font-mono text-xs font-semibold" [class.text-orange-700]="altoFuera(t.pctFuera)" [class.dark:text-orange-300]="altoFuera(t.pctFuera)">{{ t.fuera }} · {{ redondo(t.pctFuera) }}%</td>
              <td class="px-3 py-2.5 text-right font-mono text-xs font-semibold">{{ t.colaboraciones }}</td>
              <td class="px-3 py-2.5">
                @if (t.categoriaTop) {
                  <span class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-semibold whitespace-nowrap" [class]="colorCategoria(t.categoriaTop)">{{ t.categoriaTop }}</span>
                }
              </td>
            </tr>
          </ng-template>

          <ng-template #filaLista let-t let-baja="baja">
            <li class="flex items-center gap-3 py-2.5 text-[13px]">
              <span class="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-superficie-3 font-titulo text-[10.5px] font-bold text-texto-2" aria-hidden="true">{{ iniciales(t.nombre) }}</span>
              <span class="min-w-0 flex-1">
                <b class="block truncate" [class.text-texto-2]="baja">{{ t.nombre }} @if (baja) { <span class="font-normal text-texto-3">· de baja</span> }</b>
                <span class="mt-1 block h-1.5 overflow-hidden rounded-full bg-superficie-3" aria-hidden="true"><i class="block h-full" [class]="baja ? 'bg-texto-3' : 'bg-acento'" [style.width.%]="(t.atenciones / maxEquipo()) * 100"></i></span>
              </span>
              <span class="text-right text-[11.5px] text-texto-3">
                <b class="block font-mono text-sm text-texto">{{ t.atenciones }}</b>
                <span [class.text-orange-700]="altoFuera(t.pctFuera)" [class.dark:text-orange-300]="altoFuera(t.pctFuera)" [class.font-semibold]="altoFuera(t.pctFuera)">{{ redondo(t.pctFuera) }}% fuera</span>
              </span>
            </li>
          </ng-template>
        }
      }
    </div>
  `,
})
export class DashboardSoporteVistaComponent {
  readonly datos = input.required<DashboardSoporte>();
  /** The previous period with the same filters (null if it failed) */
  readonly anterior = input<DashboardSoporte | null>(null);
  /** The last 6 months up to the period end, for short periods (null = use datos) */
  readonly tendencia = input<DashboardSoporte | null>(null);
  readonly periodo = input.required<PeriodoDashboard>();
  readonly alcance = input.required<AlcanceDashboard>();
  /** Ids of the technicians whose account is deactivated: listed apart in Equipo */
  readonly inactivosIds = input<ReadonlySet<number>>(new Set());
  readonly hoy = input.required<string>();
  /** A bar of the drill-down was clicked; its id is 'p<id>', 'g<id>' or 'a<id>' */
  readonly elegir = output<FilaRanking>();
  readonly quitar = output<NivelAlcance>();
  readonly limpiar = output<void>();
  /** A day of the calendar was tapped (ISO date) */
  readonly verDia = output<string>();
  /** A month point of the trend was tapped (YYYY-MM) */
  readonly verMes = output<string>();
  /** A week point of an area's card was tapped */
  readonly verSemana = output<{ desde: string; hasta: string; rango: string; areaId: number; area: string }>();

  protected readonly pestanas = PESTANAS;
  protected readonly pestana = signal<Pestana>('demanda');
  protected readonly dias = DIAS;
  protected readonly sinDatos = SIN_DATOS;
  protected readonly numero = num;
  protected readonly corta = categoriaCorta;
  protected readonly colorCategoria = colorCategoria;
  protected claseVariacion(c: Variacion): string {
    return TONO_VARIACION[c.tono];
  }
  protected readonly tonoHallazgo = TONO_HALLAZGO;
  protected readonly orden = signal<OrdenEquipo>('atenciones');
  protected readonly columnas: readonly { clave: OrdenEquipo; texto: string; num: boolean }[] = [
    { clave: 'nombre', texto: 'Técnico', num: false },
    { clave: 'atenciones', texto: 'Atenciones', num: true },
    { clave: 'fuera', texto: 'Fuera de turno', num: true },
    { clave: 'colaboraciones', texto: 'Colaboraciones', num: true },
  ];

  // --- Numbers ---

  protected readonly cambioAtenciones = computed<Variacion | null>(() => {
    const ant = this.anterior();
    if (!ant) return null;
    const v = variacion(this.datos().ficha.casos, totalHasta(ant.charts.calendario.datos, this.periodo().corteAnterior));
    if (v === null) return null;
    return { texto: v === 0 ? 'igual' : `${v > 0 ? '↑' : '↓'} ${Math.abs(v)}%`, tono: 'neutro' };
  });

  protected readonly cambioFuera = computed<Variacion | null>(() => {
    const ant = this.anterior();
    if (!ant || !ant.ficha.casos || !this.datos().ficha.casos) return null;
    const pts = Math.round(this.datos().ficha.fuera_pct - ant.ficha.fuera_pct);
    if (pts === 0) return { texto: 'igual', tono: 'neutro' };
    // More after-hours work is the bad direction
    return { texto: `${pts > 0 ? '↑' : '↓'} ${Math.abs(pts)} pts`, tono: pts > 0 ? 'mal' : 'bien' };
  });

  protected readonly cambioDominante = computed<Variacion | null>(() => {
    const ant = this.anterior()?.ficha.dominante;
    const ahora = this.datos().ficha.dominante;
    if (!ant || !ahora) return null;
    return { texto: ant === ahora ? 'igual' : `antes: ${categoriaCorta(ant)}`, tono: 'neutro' };
  });

  protected readonly spark = computed(() => {
    const d = this.datos().charts;
    const p = this.periodo();
    const serie = cantidadMeses(p.actual) <= 2 ? serieDiaria(p.actual, d.calendario.datos, this.hoy()) : d.evolucion.values;
    return serie.some((v) => v > 0) ? rutaSpark(serie) : '';
  });

  protected readonly hallazgos = computed(() => hallazgos(this.datos(), this.anterior(), this.periodo(), this.hoy()));

  /** Areas with cases in the period, and the change against the previous one */
  protected readonly areasAtendidas = computed(() => contarAreas(this.datos()));
  protected readonly cambioAreas = computed<Variacion | null>(() => {
    const ant = this.anterior();
    // A running period has fewer days than the previous one: no fair count to compare
    if (!ant || this.periodo().corteAnterior !== null) return null;
    const d = this.areasAtendidas() - contarAreas(ant);
    return { texto: d === 0 ? 'igual' : `${d > 0 ? '+' : '−'}${Math.abs(d)}`, tono: 'neutro' };
  });

  // --- Demand ---

  protected readonly mesCorto = computed(() => cantidadMeses(this.periodo().actual) <= 2);
  protected readonly semanas = computed(() => semanasCalendario(this.periodo().actual, this.datos().charts.calendario.datos, this.hoy()));
  private readonly maxDia = computed(() => Math.max(1, ...this.datos().charts.calendario.datos.map(([, t]) => t)));
  protected readonly resumenCalendario = computed(() => {
    const datos = this.datos().charts.calendario.datos;
    if (!datos.length) return 'Calendario de atenciones por día: sin atenciones.';
    const [fecha, total] = datos.reduce((m, x) => (x[1] > m[1] ? x : m));
    return `Calendario de atenciones por día. El día más cargado fue el ${Number(fecha.slice(8, 10))}/${fecha.slice(5, 7)} con ${total}.`;
  });

  protected mezcla(pct: number): string {
    return `color-mix(in srgb, var(--color-acento) ${pct}%, var(--color-superficie))`;
  }

  protected fondo(c: CeldaCalendario): string {
    if (c.fuera) return 'transparent';
    if (c.valor === null) return 'var(--color-superficie-2)';
    if (c.valor === 0) return 'var(--color-superficie-3)';
    return this.mezcla(Math.round(14 + (c.valor / this.maxDia()) * 76));
  }

  protected textoCelda(c: CeldaCalendario): string {
    const oscuro = c.valor !== null && c.valor / this.maxDia() > 0.55;
    return [
      oscuro ? 'text-white' : c.valor === null ? 'text-texto-3/60' : 'text-texto-2',
      c.hoy ? 'ring-2 ring-acento ring-offset-1 ring-offset-superficie' : '',
    ].join(' ');
  }

  /** Long periods: the weeks × weekdays heatmap */
  protected readonly calendarioLargo = computed<CalendarioLargo>(() => calendarioSemanas(this.datos().charts.calendario));

  /** A heatmap cell ([week, weekday, cases]) of a day with cases opens that day */
  protected clicCalendario(valor: unknown): void {
    if (!Array.isArray(valor) || !valor[2]) return;
    const fecha = this.calendarioLargo().fechas.get(`${valor[0]}-${valor[1]}`);
    if (fecha) this.verDia.emit(fecha);
  }

  private readonly serieMeses = computed(() =>
    cantidadMeses(this.periodo().actual) >= 6 || !this.tendencia() ? this.datos().charts.evolucion : this.tendencia()!.charts.evolucion);

  /** A point of the monthly trend opens that month's attentions */
  protected clicMes(i: number): void {
    const e = this.serieMeses();
    const mes = e.labels[i];
    if (/^\d{4}-\d{2}$/.test(mes ?? '') && e.values[i]) this.verMes.emit(mes);
  }
  protected readonly tituloEvolucion = computed(() => (cantidadMeses(this.periodo().actual) >= 6 || !this.tendencia() ? 'Por mes' : 'Últimos 6 meses'));
  protected readonly evolucion = computed(() => {
    const e = this.serieMeses();
    return graficoLineas({ categorias: etiquetasMes(e.labels), series: [{ nombre: 'Atenciones', color: 'var(--serie-1)', valores: e.values }] }, 'Mes');
  });

  protected readonly categorias = computed<FilaRanking[]>(() => {
    const c = this.datos().charts.categoria;
    return c.labels.map((etiqueta, i) => ({ etiqueta, valor: c.values[i] ?? 0 }));
  });

  // --- Areas ---

  protected readonly migas = computed(() => {
    const a = this.alcance();
    const niveles: { nivel: NivelAlcance; nombre: string; siguiente: NivelAlcance | null }[] = [];
    if (a.padre) niveles.push({ nivel: 'padre', nombre: a.padre.nombre, siguiente: 'grupo' });
    if (a.grupo) niveles.push({ nivel: 'grupo', nombre: a.grupo.nombre, siguiente: 'area' });
    if (a.area) niveles.push({ nivel: 'area', nombre: a.area.nombre, siguiente: null });
    return niveles;
  });

  protected readonly rutaCompleta = computed(() => this.migas().map((m) => m.nombre).join(' › '));

  /** Areas of the period, the one picked (the first by default) and the list search */
  protected readonly areas = computed(() => listaAreas(this.datos(), this.anterior()));
  protected readonly areaId = signal<number | null>(null);
  protected readonly elegida = computed(() => this.areas().find((a) => a.id === this.areaId()) ?? this.areas()[0] ?? null);
  protected readonly buscarArea = signal('');
  protected readonly areasFiltradas = computed(() => {
    const q = this.buscarArea().trim().toLowerCase();
    return q ? this.areas().filter((a) => `${a.nombre} ${a.ruta}`.toLowerCase().includes(q)) : this.areas();
  });
  /** Per-area changes only for finished periods (a running one has fewer days) */
  protected readonly conCambio = computed(() => !!this.anterior() && this.periodo().corteAnterior === null);
  protected readonly cambioDe = cambioNodo;

  protected claseCambio(sentido: string): string {
    return sentido === 'sube' ? 'text-critico-texto' : sentido === 'baja' ? 'text-ok-texto' : 'text-texto-3';
  }

  // --- Team ---

  private readonly equipo = computed(() => ordenarEquipo(filasEquipo(this.datos()), this.orden()));
  protected readonly activos = computed(() => this.equipo().filter((t) => !this.inactivosIds().has(t.id)));
  protected readonly inactivos = computed(() => this.equipo().filter((t) => this.inactivosIds().has(t.id)));
  protected readonly verInactivos = signal(false);
  protected readonly maxEquipo = computed(() => Math.max(1, ...this.equipo().map((t) => t.atenciones)));
  private readonly pctEquipo = computed(() => this.datos().ficha.fuera_pct);

  /** At least 10 points above the team: highlighted */
  protected altoFuera(pct: number): boolean {
    return pct >= this.pctEquipo() + 10;
  }

  protected redondo(v: number): number {
    return Math.round(v);
  }

  protected iniciales(nombre: string): string {
    return (nombre ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
  }

  /** "Martes 13/10: 29 atenciones" */
  protected etiquetaDia(c: CeldaCalendario): string {
    const dow = (new Date(`${c.fecha}T12:00:00`).getDay() + 6) % 7;
    return `${DIAS_LARGOS[dow]} ${c.dia}/${c.fecha.slice(5, 7)}: ${c.valor} ${c.valor === 1 ? 'atención' : 'atenciones'}`;
  }

  // --- Tabs ---

  protected irA(destino: DestinoHallazgo): void {
    this.pestana.set(destino);
    document.getElementById('tab-' + destino)?.focus();
  }

  /** Arrow keys move between tabs (WAI-ARIA tabs pattern) */
  protected mover(e: KeyboardEvent): void {
    const i = PESTANAS.findIndex((t) => t.clave === this.pestana());
    let j = i;
    if (e.key === 'ArrowRight') j = (i + 1) % PESTANAS.length;
    else if (e.key === 'ArrowLeft') j = (i - 1 + PESTANAS.length) % PESTANAS.length;
    else if (e.key === 'Home') j = 0;
    else if (e.key === 'End') j = PESTANAS.length - 1;
    else return;
    e.preventDefault();
    this.irA(PESTANAS[j].clave as DestinoHallazgo);
  }
}

/** "YYYY-MM-DD" as a UTC date (no timezone shift) */
function fechaUtc(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}

function fechaDdMm(f: Date): string {
  return `${String(f.getUTCDate()).padStart(2, '0')}/${String(f.getUTCMonth() + 1).padStart(2, '0')}/${f.getUTCFullYear()}`;
}

/** Weeks (columns, Monday first) × weekdays (rows) between the first and last day with cases */
function calendarioSemanas(cal: DashboardSoporte['charts']['calendario']): CalendarioLargo {
  if (!cal.inicio || !cal.fin) return { opciones: {}, tabla: { columnas: [], filas: [] }, filas: 0, fechas: new Map() };
  const porDia = new Map(cal.datos);
  const inicio = fechaUtc(cal.inicio);
  const fin = fechaUtc(cal.fin);
  const lunes = new Date(inicio.getTime() - ((inicio.getUTCDay() + 6) % 7) * DIA_MS);
  const semanas = Math.floor((fin.getTime() - lunes.getTime()) / DIA_MS / 7) + 1;
  const celdas: [number, number, number][] = [];
  const fechas = new Map<string, string>();
  const columnas: string[] = [];
  const filasTabla: (string | number)[][] = [];
  for (let s = 0; s < semanas; s++) {
    let etiqueta = '';
    const fila: (string | number)[] = [];
    for (let d = 0; d < 7; d++) {
      const dia = new Date(lunes.getTime() + (s * 7 + d) * DIA_MS);
      const iso = dia.toISOString().slice(0, 10);
      const dentro = dia >= inicio && dia <= fin;
      if (dentro) {
        celdas.push([s, d, porDia.get(iso) ?? 0]);
        fechas.set(`${s}-${d}`, iso);
      }
      fila.push(dentro ? porDia.get(iso) ?? 0 : '—');
      if (dia.getUTCDate() === 1 || (s === 0 && d === 0)) etiqueta = MESES_CORTOS[dia.getUTCMonth()];
    }
    columnas.push(etiqueta);
    filasTabla.push([fechaDdMm(new Date(lunes.getTime() + s * 7 * DIA_MS)), ...fila]);
  }
  return {
    opciones: opcionesMapaCalor({
      x: columnas,
      y: DIAS,
      celdas,
      nombreValor: 'Atenciones',
      tituloCelda: (x, y) => fechaDdMm(fechaUtc(fechas.get(`${x}-${y}`) ?? cal.inicio!)),
    }),
    tabla: { columnas: ['Semana del', ...DIAS_LARGOS], filas: filasTabla },
    filas: semanas,
    fechas,
  };
}

/** The heatmap plus each cell's date ("week-weekday" → ISO), to open a tapped day */
interface CalendarioLargo extends GraficoListo {
  fechas: ReadonlyMap<string, string>;
}


/** "2026-01" → "ene", or "ene 25" when the months cross years */
export function etiquetasMes(labels: readonly string[]): string[] {
  const anios = new Set(labels.map((l) => l.slice(0, 4)));
  return labels.map((l) => {
    if (!/^\d{4}-\d{2}$/.test(l)) return l;
    const mes = MESES_CORTOS[Number(l.slice(5, 7)) - 1];
    return anios.size > 1 ? `${mes} ${l.slice(2, 4)}` : mes;
  });
}

/** Areas with at least one case */
function contarAreas(d: DashboardSoporte): number {
  return d.charts.arbol_conteos.areas.filter((a) => a.total > 0).length;
}
