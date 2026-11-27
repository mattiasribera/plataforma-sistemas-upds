import { Component, computed, ElementRef, inject, input, OnInit, signal, viewChild } from '@angular/core';
import { FichaDirective } from '../../compartido/ficha.directive';
import { ResaltarDirective } from '../../compartido/resaltar.directive';
import { ResaltadoService } from '../../core/resaltado.service';
import { BotonGuardarDirective } from '../../compartido/boton-guardar.directive';
import { confirmarGuardado } from '../../compartido/guardado';
import { AccionFila } from '../../compartido/acciones-fila';
import { AccionesFilaComponent } from '../../compartido/acciones-fila.component';
import { ChipFiltro, FiltroBarra, ValorFiltro } from '../../compartido/barra-filtros';
import { BarraFiltrosComponent } from '../../compartido/barra-filtros.component';
import { FiltroFechasComponent } from '../../compartido/filtro-fechas.component';
import { chipsRango } from '../../compartido/rango-fechas';
import { EstadoVacioComponent } from '../../compartido/estado-vacio.component';
import { EsqueletoComponent } from '../../compartido/esqueleto.component';
import { faseCarga } from '../../compartido/estado-carga';
import { EstadoErrorComponent } from '../../compartido/estado-error.component';
import { EstadoChipComponent } from '../../compartido/estado-chip.component';
import { FechaPipe } from '../../compartido/fecha.pipe';
import { FormsModule } from '@angular/forms';
import { BuscadorComponent, normalizar, OpcionBuscador } from '../../compartido/buscador.component';
import { FichasReparacionComponent } from '../../compartido/fichas-reparacion.component';
import { HistorialBajasComponent } from './historial-bajas.component';
import { IconoComponent } from '../../compartido/icono.component';
import { ModalComponent } from '../../compartido/modal.component';
import { AuthService } from '../../core/auth.service';
import { PermisosService } from '../../core/permisos.service';
import { CatalogosService } from '../../core/catalogos.service';
import { descargarCsv } from '../../core/exportar';
import { fechaActual, formatoFecha } from '../../core/fechas';
import { environment } from '../../../environments/environment';
import {
  AmbientePc, Atencion, EstadoAtencion, MedioSolicitud, Perfil, PlantillaAtencion, Software, SolicitudBaja, TipoAtencion, TurnoCodigo,
} from '../../core/modelos';
import { NotificacionesService } from '../../core/notificaciones.service';
import { FiltroOperacion, OperacionService } from '../../core/operacion.service';
import { SoftwareService } from '../../core/software.service';
import {
  ACCIONES_PROGRAMA, CATEGORIAS_TICKET, CategoriaTicket, CHECKLIST_PREVENTIVO, COLOR_CATEGORIA, DetallesTicket,
  MEDIOS_SOLICITUD, PEDIDOS_DOCENTE, RESULTADOS_CORRECTIVO, SUBTIPOS_LABORATORIO, SUBTIPOS_TECNICO, textoDe, TIPOS_PERSONA, TIPOS_TICKET,
  TURNOS_TICKET,
} from '../../core/tickets';
import { LaboratorioCroquisComponent } from '../panel/laboratorio-croquis.component';
import { ClonarAtencionComponent, DatosClonado } from './clonar-atencion.component';
import { PlantillaSelectorComponent } from './plantilla-selector.component';
import { TicketAtencionComponent } from './ticket-atencion.component';
import { ConfirmacionService } from '../../core/confirmacion.service';
import { SoporteService, UsuarioSoporte } from '../../core/soporte.service';
import { devoluciones, escaladaPendiente, MOTIVO_BLOQUEO_ESCALADA, puedeEscalar, textoDevolucion } from './escalado-soporte';
import { Router, RouterLink } from '@angular/router';
import { rutaFichaPc } from '../../core/ficha-pc';
import { ChecklistItem, ChecklistService, LabChecklist } from '../../core/checklist.service';
import { ChecklistLabComponent, faltantes, RespuestaForm } from './checklist-lab.component';
import { GuiasSugeridasComponent } from './guias-sugeridas.component';
import { SelectorSoftwareComponent } from './selector-software.component';
import { descripcionProgramas, detallesConProgramas, idsEnTexto, nombresProgramas, PEDIDO_INSTALAR, validarProgramas } from '../../core/software-ticket';
import { CategoriaGuia } from '../../core/guias.service';

const PRIORIDADES: Record<number, { texto: string; clase: string }> = {
  1: { texto: 'Alta', clase: 'bg-red-100 text-red-700' },
  2: { texto: 'Media', clase: 'bg-amber-100 text-amber-800' },
  3: { texto: 'Baja', clase: 'bg-slate-100 text-slate-600' },
};
/** Labels of the attention states (chip colours come from `ESTADOS_APP`) */
const ESTADOS: Record<EstadoAtencion, { texto: string }> = {
  pendiente: { texto: 'Pendiente' },
  en_proceso: { texto: 'En proceso' },
  resuelto: { texto: 'Resuelto' },
};
/** Tipos que se hacen sobre PCs: laboratorio y PCs obligatorios */
const TIPOS_CON_PC: TipoAtencion[] = ['programas', 'preventivo', 'correctivo'];
/** Open / close lab: a single ticket per lab, without PCs */
const TIPOS_LAB_COMPLETO: TipoAtencion[] = ['apertura_lab', 'cierre_lab'];
/**
 * Types that can be cloned into other labs (Django `lab_clonar`). A correctivo
 * changes PC states and a cambio_estado is automatic, so neither is copied.
 */
const TIPOS_CLONABLES: TipoAtencion[] = ['docente', 'programas', 'preventivo', 'personal'];

/** Tickets creados juntos (mismo lote) se muestran como una sola fila */
interface Grupo {
  clave: string;
  tickets: Atencion[];
  primero: Atencion;
  estado: EstadoAtencion;
  resueltos: number;
}

/** Datos del formulario: un ticket con varias PCs */
interface FormTicket extends Partial<Atencion> {
  categoria: Exclude<CategoriaTicket, 'sistema'>;
  det: DetallesTicket;
  pcs: number[];
  colaboradores: string[];
  /** Mostrar el croquis en atención a docente (opcional) */
  verPcs: boolean;
  /** El docente no está en la lista: se escribe su nombre */
  otroSolicitante: boolean;
  /** Open/close checklist answers by item id (new apertura_lab / cierre_lab only) */
  checklist: Record<number, RespuestaForm>;
}

/**
 * Atenciones (tickets) en 3 categorías, cada tipo con su formulario:
 *  1. Atención a docente: laboratorio, docente y qué pidió.
 *  2. Técnico: programas (qué se instaló), mantenimiento preventivo
 *     (checklist) y correctivo: una FICHA POR PC (fallas, diagnóstico,
 *     corrección, pieza y cómo queda la PC), que cambia su estado.
 *  3. Atención personal: atención académica a una persona.
 *  4. Abrir / cerrar lab: a single ticket per lab, without PCs.
 * Cada PC marcada se guarda como un ticket, unidos por el mismo lote.
 * Arriba, las solicitudes de baja pendientes (las resuelve admin/encargado) y su historial.
 */
@Component({
  selector: 'app-atenciones-lista',
  imports: [ResaltarDirective, BotonGuardarDirective, RouterLink, EstadoVacioComponent, EsqueletoComponent, EstadoErrorComponent, BarraFiltrosComponent, FiltroFechasComponent, AccionesFilaComponent, EstadoChipComponent,
    FormsModule, IconoComponent, ModalComponent, FechaPipe, LaboratorioCroquisComponent, BuscadorComponent, FichasReparacionComponent,
    TicketAtencionComponent, ClonarAtencionComponent, PlantillaSelectorComponent, ChecklistLabComponent, GuiasSugeridasComponent,
    FichaDirective, SelectorSoftwareComponent, HistorialBajasComponent],
  template: `
    <!-- SOLICITUDES DE BAJA -->
    @if (solicitudes().length) {
      <section class="tarjeta mb-4 border-l-4 border-l-rose-500 p-3">
        <h2 class="mb-2 flex items-center gap-2 text-sm font-semibold">
          <app-icono nombre="alerta" [tamano]="16" class="text-rose-600" /> Solicitudes de baja pendientes
          <span class="chip bg-rose-100 text-rose-700">{{ solicitudes().length }}</span>
          <app-historial-bajas class="ml-auto" />
        </h2>
        <div class="space-y-1.5">
          @for (s of solicitudes(); track s.id) {
            <div class="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm">
              <span class="font-mono font-semibold">{{ s.pc?.etiqueta }}</span>
              <span class="text-slate-500">{{ s.pc?.ambiente?.codigo }}</span>
              <span class="min-w-40 flex-1">{{ s.motivo }}</span>
              <span class="text-xs text-slate-400">{{ s.autor?.nombre_completo }} · {{ s.solicitado_en | fecha: 'fechaHora' }}</span>
              @if (gestionaAtenciones()) {
                <button class="btn-peligro btn-sm" (click)="resolverBaja(s, true)">Dar de baja</button>
                <button class="btn-secundario btn-sm" (click)="resolverBaja(s, false)">Rechazar</button>
              } @else {
                <app-estado-chip estado="pendiente" etiqueta="Esperando al encargado" />
              }
            </div>
          }
        </div>
      </section>
    } @else {
      <div class="mb-2 flex justify-end"><app-historial-bajas /></div>
    }

    <app-barra-filtros etiqueta="Filtros de tickets" [conBusqueda]="false" [filtros]="filtrosBarra()" [chipsExtra]="chipsFechas()"
                       (elegir)="elegirFiltro($event.clave, $event.valor)" (quitar)="quitarFecha($event)" (limpiar)="limpiarFiltros()">
      @if (!soloPropios()) {
      <div class="flex h-9 rounded-lg bg-superficie-3 p-0.5" role="group" aria-label="Tickets de">
        <button type="button" class="toque rounded-md px-3 text-sm font-medium transition" [attr.aria-pressed]="soloMios"
                [class]="soloMios ? 'bg-superficie text-acento-texto shadow-sombra-1' : 'text-texto-2'" (click)="soloMios = true; cargar()">Míos</button>
        <button type="button" class="toque rounded-md px-3 text-sm font-medium transition" [attr.aria-pressed]="!soloMios"
                [class]="!soloMios ? 'bg-superficie text-acento-texto shadow-sombra-1' : 'text-texto-2'" (click)="soloMios = false; cargar()">Todos</button>
      </div>
      }
      <app-filtro-fechas [desde]="desde || null" [hasta]="hasta || null"
                         (cambiar)="desde = $event.desde ?? ''; hasta = $event.hasta ?? ''; cargar()" />
    </app-barra-filtros>

    @if (fase() === 'datos') {
    <p class="mb-2 text-xs text-slate-500">
      {{ filtrados().length }} ticket(s) en {{ grupos().length }} registro(s)@if (soloMios) { · <b>{{ cuentaMia().registre }}</b> registrados por ti y <b>{{ cuentaMia().colabore }}</b> como colaborador }.
    </p>
    }

    @if (fase() === 'cargando') {
      <app-esqueleto forma="filas" [cantidad]="6" etiqueta="Cargando tickets…" />
    } @else if (fase() === 'error') {
      <app-estado-error titulo="No se cargaron los tickets" [mensaje]="error()" [ocupado]="cargando()" (reintentar)="cargar()" />
    } @else if (grupos().length) {
    <ul class="superficie-lista divide-y divide-borde" aria-label="Tickets">
      @for (g of grupos(); track g.clave) {
        <li class="fila" appResaltar="atenciones-lab" [resaltarId]="g.tickets">
          <div class="flex flex-wrap items-start gap-3 px-1 py-3 sm:px-2">
            <div class="w-16 shrink-0 text-xs text-slate-500 sm:w-20">
              <p class="font-semibold text-slate-700">{{ g.primero.creado_en | fecha }}</p>
              <p>{{ g.primero.creado_en | fecha: 'hora' }}</p>
            </div>
            <div class="min-w-0 flex-1 sm:min-w-56">
              <p class="flex flex-wrap items-center gap-1.5 text-sm">
                <span class="chip" [class]="colorCategoria[tipos[g.primero.tipo].categoria]">{{ tipos[g.primero.tipo].texto }}</span>
                @if (g.primero.ambiente_id && g.primero.ambiente?.codigo) {
                  <span class="font-semibold" appFicha="laboratorio" [fichaId]="g.primero.ambiente_id" [fichaNombre]="g.primero.ambiente!.codigo">{{ g.primero.ambiente!.codigo }}</span>
                } @else { <span class="font-semibold">Sin lab</span> }
                @if (g.primero.urgente) { <span class="chip bg-red-100 text-red-800"><app-icono nombre="alerta" [tamano]="12" /> Urgente</span> }
                @if (g.primero.prioridad === 1) { <span class="chip" [class]="prioridades[1].clase">Alta</span> }
                @if (g.primero.turno) { <span class="chip bg-slate-100 text-slate-600">{{ nombreTurno[g.primero.turno] }}</span> }
                @if (g.primero.medio_solicitud === 'WhatsApp') { <span class="chip bg-emerald-50 text-emerald-700">WhatsApp</span> }
                @if (g.primero.fuera_de_turno) {
                  <app-estado-chip estado="fuera_de_turno" titulo="Lo registró fuera de su turno del día" />
                }
              </p>

              @switch (g.primero.tipo) {
                @case ('docente') {
                  <p class="mt-0.5 text-sm"><span class="text-slate-500">Docente:</span> {{ solicitante(g.primero) || '—' }}
                    @if (det(g.primero).pedido) { <span class="chip ml-1 bg-sky-50 text-sky-700">{{ textoDe(pedidos, det(g.primero).pedido) }}</span> }</p>
                  <p class="text-sm"><span class="text-slate-500">Pidió:</span> {{ g.primero.descripcion }}</p>
                  @if (det(g.primero).software_ids?.length) {
                    <p class="text-xs text-slate-500">Programas: {{ programas(det(g.primero).software_ids) }}</p>
                  }
                }
                @case ('programas') {
                  <p class="mt-0.5 text-sm font-medium">{{ g.primero.descripcion }}</p>
                  @if (solicitante(g.primero)) { <p class="text-xs text-slate-500">Lo pidió {{ solicitante(g.primero) }}</p> }
                }
                @case ('preventivo') {
                  <p class="mt-1 flex flex-wrap gap-1">
                    @for (c of det(g.primero).checklist ?? []; track c) { <span class="chip bg-emerald-50 text-emerald-700">✓ {{ textoDe(checklist, c) }}</span> }
                  </p>
                }
                @case ('correctivo') {
                  @if (fichasDistintas(g)) {
                    <!-- Una ficha distinta por PC -->
                    <div class="mt-1 space-y-0.5">
                      @for (t of g.tickets; track t.id) {
                        <p class="text-sm">
                          @if (rutaFicha(t); as ruta) { <a class="font-mono font-bold text-marca-700 hover:underline" [routerLink]="ruta" appFicha="pc" [fichaId]="t.pc_id" [fichaNombre]="t.pc?.etiqueta ?? ''">{{ t.pc?.etiqueta }}</a> }
                          @else { <b class="font-mono">{{ t.pc?.etiqueta ?? '—' }}</b> } {{ t.descripcion }}
                          @if (det(t).resultado; as r) { <span class="ml-1"><app-estado-chip [estado]="r" [etiqueta]="textoDe(resultados, r)" /></span> }
                          @if (t.pieza) { <span class="text-xs text-slate-500"> · pieza: {{ t.pieza }}</span> }
                        </p>
                      }
                    </div>
                  } @else {
                    <p class="mt-0.5 text-sm"><span class="text-slate-500">Falla:</span> {{ g.primero.descripcion }}
                      @if (det(g.primero).resultado; as r) { <span class="ml-1"><app-estado-chip [estado]="r" [etiqueta]="textoDe(resultados, r)" /></span> }</p>
                    @if (det(g.primero).diagnostico) { <p class="text-sm"><span class="text-slate-500">Diagnóstico:</span> {{ det(g.primero).diagnostico }}</p> }
                    @if (g.primero.pieza) { <p class="text-sm"><span class="text-slate-500">Pieza cambiada:</span> {{ g.primero.pieza }}</p> }
                  }
                }
                @case ('personal') {
                  <p class="mt-0.5 text-sm"><span class="text-slate-500">Atendió a:</span> {{ det(g.primero).persona || g.primero.solicitante || '—' }}
                    <span class="text-xs text-slate-500">{{ datosPersona(g.primero) }}</span></p>
                  <p class="text-sm"><span class="text-slate-500">Motivo:</span> {{ g.primero.descripcion }}</p>
                }
                @case ('apertura_lab') {
                  <p class="mt-0.5 text-sm">Laboratorio abierto@if (g.primero.pc_id) { · {{ g.tickets.length }} PC(s) }</p>
                }
                @case ('cierre_lab') {
                  <p class="mt-0.5 text-sm">Laboratorio cerrado@if (g.primero.pc_id) { · {{ g.tickets.length }} PC(s) }</p>
                }
                @case ('cambio_estado') {
                  <p class="mt-0.5 text-sm"><span class="text-slate-500">Cambio:</span> {{ g.tickets.length > 1 ? g.tickets.length + ' PCs · ' + g.primero.descripcion.split(': ')[1] : g.primero.descripcion }}</p>
                }
              }
              @if (g.primero.solucion) {
                <p class="text-sm"><span class="text-slate-500">{{ etiquetaSolucion(g.primero.tipo) }}</span> {{ g.primero.solucion }}</p>
              }
              @if (devuelta(g.primero); as dev) {
                <p class="mt-1 flex flex-wrap items-center gap-1.5 text-sm">
                  <app-estado-chip estado="pendiente" [etiqueta]="dev.texto" [titulo]="dev.titulo" />
                  <span class="text-texto-2">Motivo:</span> <span class="font-medium text-texto">{{ dev.motivo }}</span>
                </p>
              }

              <p class="mt-1 flex flex-wrap items-center gap-1">
                @for (t of g.tickets.slice(0, 8); track t.id) {
                  @if (t.pc?.etiqueta) { <span class="chip bg-slate-100 font-mono text-[11px] text-slate-700">{{ t.pc?.etiqueta }}</span> }
                }
                @if (g.tickets.length > 8) { <span class="chip bg-slate-100 text-slate-600">+{{ g.tickets.length - 8 }}</span> }
                @if (g.tickets.length > 1) { <span class="chip bg-indigo-100 text-indigo-700">{{ g.tickets.length }} PCs · {{ g.tickets.length }} tickets</span> }
                @if (g.primero.soporte_id) {
                  @if (escalada(g.primero)) {
                    <app-estado-chip estado="en_proceso" etiqueta="Escalado a Soporte" [titulo]="motivoEscalada" />
                  } @else {
                    <app-estado-chip estado="resuelto" etiqueta="Resuelto por Soporte" />
                  }
                }
                @if (g.primero.autor?.nombre_completo; as autor) {
                  <span class="text-xs text-slate-400">registró <span appFicha="auxiliar" [fichaId]="g.primero.auxiliar_id" [fichaNombre]="autor">{{ autor }}</span></span>
                }
                @if (colaboreEn(g.primero)) {
                  <span class="chip bg-amber-100 text-amber-800">Colaboraste</span>
                }
                @if (g.primero.colaboradores?.length) {
                  <span class="chip bg-indigo-50 text-indigo-700"><app-icono nombre="usuarios" [tamano]="11" /> con {{ nombresColaboradores(g.primero) }}</span>
                }
              </p>
            </div>
            <!-- Estado y acciones: franja de abajo en el celular, columna a la derecha en PC -->
            <div class="flex w-full items-center justify-between gap-1.5 pt-1 sm:w-auto sm:flex-col sm:items-end sm:justify-start sm:pt-0">
              <app-estado-chip [estado]="g.estado"
                               [etiqueta]="estados[g.estado].texto + (g.tickets.length > 1 && g.estado !== 'resuelto' ? ' · ' + g.resueltos + '/' + g.tickets.length : '')" />
              <div class="flex items-center gap-0.5">
                <app-acciones-fila [acciones]="accionesDe(g)" [nombre]="'ticket ' + g.primero.id" (elegir)="accion($event, g)" />
                @if (g.tickets.length > 1) {
                  <button class="btn-icono" (click)="alternar(g.clave)" title="Ver cada ticket" aria-label="Ver cada ticket" [attr.aria-expanded]="abiertos().has(g.clave)">
                    <app-icono nombre="siguiente" [tamano]="15" class="transition" [class.rotate-90]="abiertos().has(g.clave)" />
                  </button>
                }
              </div>
            </div>
          </div>

          <!-- Detalle: un ticket por PC -->
          @if (abiertos().has(g.clave)) {
            <div class="mb-3 grid gap-1 rounded-control bg-superficie-2 p-2 sm:grid-cols-2 lg:grid-cols-3">
              @for (t of g.tickets; track t.id) {
                <div class="flex items-center gap-2 rounded-md bg-superficie px-2 py-1 text-sm">
                  @if (rutaFicha(t); as ruta) { <a class="font-mono text-xs text-marca-700 hover:underline" [routerLink]="ruta" title="Ver la ficha de la PC">{{ t.pc?.etiqueta }}</a> }
                  @else { <span class="font-mono text-xs">{{ t.pc?.etiqueta || '—' }}</span> }
                  <span class="ml-auto"><app-estado-chip [estado]="t.estado" /></span>
                  @if (puedeAtender() && t.tipo !== 'cambio_estado') {
                    @if (t.estado !== 'resuelto' && !escalada(t)) {
                      <button class="btn-icono text-ok-texto" (click)="estadoTicket(t, 'resuelto')" title="Resuelto" aria-label="Resuelto"><app-icono nombre="check" [tamano]="14" /></button>
                    }
                  }
                </div>
              }
            </div>
          }
        </li>
      }
    </ul>
    } @else {
        @if (hayFiltros()) {
          <app-estado-vacio class="tarjeta" variante="sin-resultados" titulo="Ningún ticket coincide con los filtros"
                            descripcion="Prueba con otro laboratorio, turno o rango de fechas, o limpia los filtros." accion="Limpiar filtros" (accionar)="limpiarFiltros()" />
        } @else {
          <app-estado-vacio class="tarjeta" titulo="Todavía no hay tickets"
                            [descripcion]="soloMios ? 'No registraste ni colaboraste en ningún ticket todavía.' : 'Cuando el equipo registre una atención, aparecerá aquí.'"
                            [accion]="puedeAtender() ? 'Nuevo ticket' : ''" (accionar)="nuevo()" />
        }
    }

    <!-- TICKET IMPRIMIBLE -->
    <app-modal [abierto]="!!ticketAbierto()" [titulo]="'Ticket #' + (ticketAbierto()?.primero.id ?? '')" ancho="lg" (cerrar)="ticketAbierto.set(null)">
      @if (ticketAbierto(); as g) {
        <div class="zona-impresion">
          <app-ticket-atencion [atencion]="g.primero" [tickets]="g.tickets" [colaboradores]="nombresCompletosColaboradores(g.primero)" />
        </div>
      }
      <ng-container pie>
        <button class="btn-secundario" (click)="ticketAbierto.set(null)">Cerrar</button>
        <button class="btn-primario" (click)="imprimir()"><app-icono nombre="imprimir" [tamano]="16" /> Imprimir</button>
      </ng-container>
    </app-modal>

    <!-- CLONAR EN N LABORATORIOS -->
    <!-- Checklist saved with problems: one tap turns each into a pending attention -->
    <app-modal [abierto]="!!checklistGuardado()" titulo="Checklist guardado con problemas" ancho="md" (cerrar)="checklistGuardado.set(null)">
      @if (checklistGuardado(); as c) {
        <p class="mb-3 text-sm text-slate-600">
          {{ c.tipo === 'apertura' ? 'Apertura' : 'Cierre' }} de {{ c.ambiente_codigo }}: crea una atención pendiente para cada problema
          que alguien deba resolver.
        </p>
        <ul class="space-y-2">
          @for (r of problemas(c); track r.id) {
            <li class="flex flex-wrap items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2">
              <div class="min-w-0 flex-1 text-sm">
                <p class="font-medium text-slate-800">{{ r.texto }}</p>
                @if (r.nota) { <p class="text-slate-700">{{ r.nota }}</p> }
              </div>
              @if (r.atencion_id) {
                <span class="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-emerald-700">
                  <app-icono nombre="ok" [tamano]="16" /> Atención #{{ r.atencion_id }}
                </span>
              } @else {
                <button type="button" class="btn-primario min-h-11" [disabled]="creandoProblema() === r.id" (click)="problemaAAtencion(c, r.id)">
                  <app-icono nombre="reportar" [tamano]="16" /> {{ creandoProblema() === r.id ? 'Creando…' : 'Crear atención' }}
                </button>
              }
            </li>
          }
        </ul>
      }
      <ng-container pie>
        <button class="btn-secundario min-h-11" (click)="checklistGuardado.set(null)">Listo</button>
      </ng-container>
    </app-modal>

    <app-modal [abierto]="!!escalando()" titulo="Escalar a Soporte" ancho="md" (cerrar)="escalando.set(null)">
      @if (escalando(); as g) {
        <form id="form-escalar" class="space-y-3" (ngSubmit)="escalar(g)">
          <p class="text-sm text-texto-2">
            Se crea una atención pendiente en Soporte con la descripción, el laboratorio y la PC de este ticket.
            Desde entonces se cierra en Pendientes de Soporte, no aquí.
          </p>
          <div>
            <label class="etiqueta" for="esc-tecnico">Técnico (opcional)</label>
            <select class="campo" id="esc-tecnico" name="tecnico" [ngModel]="tecnicoEscalar()" (ngModelChange)="tecnicoEscalar.set($event)">
              <option [ngValue]="null">— Sin asignar —</option>
              @for (u of tecnicos(); track u.id) { <option [ngValue]="u.id">{{ u.display_name }}</option> }
            </select>
          </div>
          <div>
            <label class="etiqueta" for="esc-nota">Nota para Soporte (opcional)</label>
            <textarea class="campo" id="esc-nota" name="nota" rows="2" maxlength="300"
                      [ngModel]="notaEscalar()" (ngModelChange)="notaEscalar.set($event)"></textarea>
          </div>
          <!-- Before escalating: suggested guides; marking one records it on the lab ticket -->
          <app-guias-sugeridas titulo="¿Probaste esta guía?" [categoria]="categoriaGuiaTicket(g.primero)" [fallas]="g.primero.fallas ?? []"
                               [seleccionable]="true" [seleccionada]="guiaEscalar()" (seleccionar)="guiaEscalar.set($event)" />
        </form>
      }
      <ng-container pie>
        <button class="btn-secundario" type="button" (click)="escalando.set(null)">Cancelar</button>
        <button class="btn-primario" type="submit" form="form-escalar" [disabled]="guardando()">{{ guardando() ? 'Escalando…' : 'Escalar a Soporte' }}</button>
      </ng-container>
    </app-modal>

    <app-modal [abierto]="!!clonando()" titulo="Clonar atención" ancho="lg" (cerrar)="clonando.set(null)">
      @if (clonando(); as origen) {
        <app-clonar-atencion [origen]="origen" [laboratorios]="laboratorios()" formId="form-clonar"
                             (confirmar)="clonar(origen, $event)" (aviso)="notificaciones.aviso($event)" />
      }
      <ng-container pie>
        <button class="btn-secundario" (click)="clonando.set(null)">Cancelar</button>
        <button class="btn-primario" type="submit" form="form-clonar" [disabled]="guardando()">{{ guardando() ? 'Creando…' : 'Crear copias' }}</button>
      </ng-container>
    </app-modal>

    <!-- FORMULARIO -->
    <app-modal [abierto]="!!form()" [titulo]="form()?.id ? 'Editar ticket' : 'Nuevo ticket'" ancho="xl" (cerrar)="form.set(null)">
      @if (form(); as f) {
        <form class="space-y-4" (ngSubmit)="guardar()" id="form-atencion" (keydown.enter)="evitarEnvioConEnter($event)">
          @if (!f.id && plantillas().length) {
            <app-plantilla-selector [plantillas]="plantillas()" (aplicar)="aplicarPlantilla(f, $event)" />
          }
          <!-- 1. Categoría -->
          <div>
            <span id="at-tipo" class="etiqueta"><span class="paso">1</span> ¿Qué tipo de atención?</span>
            <div role="group" aria-labelledby="at-tipo" class="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              @for (c of categorias; track c.valor) {
                <button type="button" class="flex items-start gap-2 rounded-lg border-2 px-3 py-2 text-left transition"
                        [class]="f.categoria === c.valor ? 'border-marca-500 bg-marca-50' : 'border-slate-200 hover:border-slate-300'"
                        [attr.aria-pressed]="f.categoria === c.valor" (click)="elegirCategoria(f, c.valor)">
                  <app-icono [nombre]="c.icono" [tamano]="18" class="mt-0.5 shrink-0 text-marca-600" />
                  <span><span class="block text-sm font-semibold">{{ c.texto }}</span><span class="block text-xs text-slate-500">{{ c.ayuda }}</span></span>
                </button>
              }
            </div>
            @if (f.categoria === 'tecnico') {
              <div class="mt-2 grid gap-2 sm:grid-cols-3">
                @for (t of subtiposTecnico; track t.valor) {
                  <button type="button" class="toque rounded-lg border px-3 py-1.5 text-left transition"
                          [class]="f.tipo === t.valor ? 'border-indigo-500 bg-indigo-600 text-white' : 'border-slate-300 hover:bg-slate-50'"
                          [attr.aria-pressed]="f.tipo === t.valor" (click)="elegirTipo(f, t.valor)">
                    <span class="block text-sm font-semibold">{{ t.texto }}</span>
                    <span class="block text-xs" [class]="f.tipo === t.valor ? 'text-white/80' : 'text-slate-500'">{{ t.ayuda }}</span>
                  </button>
                }
              </div>
            }
            @if (f.categoria === 'laboratorio') {
              <div class="mt-2 grid gap-2 sm:grid-cols-2">
                @for (t of subtiposLaboratorio; track t.valor) {
                  <button type="button" class="toque rounded-lg border px-3 py-1.5 text-left transition"
                          [class]="f.tipo === t.valor ? 'border-violet-500 bg-violet-600 text-white' : 'border-slate-300 hover:bg-slate-50'"
                          [attr.aria-pressed]="f.tipo === t.valor" (click)="elegirTipo(f, t.valor)">
                    <span class="block text-sm font-semibold">{{ t.texto }}</span>
                    <span class="block text-xs" [class]="f.tipo === t.valor ? 'text-white/80' : 'text-slate-500'">{{ t.ayuda }}</span>
                  </button>
                }
              </div>
            }
          </div>

          <!-- 2. Laboratorio -->
          <div>
            <span id="at-laboratorio" class="etiqueta"><span class="paso">2</span> ¿En qué laboratorio?{{ f.tipo === 'personal' ? ' (opcional)' : ' *' }}</span>
            <div role="group" aria-labelledby="at-laboratorio" class="flex flex-wrap gap-1.5">
              @if (f.tipo === 'personal') {
                <button type="button" class="toque rounded-lg border-2 px-3 py-1.5 text-sm font-medium transition"
                        [class]="f.ambiente_id === null ? 'border-marca-500 bg-marca-50 text-marca-700' : 'border-slate-200 text-slate-500 hover:border-slate-300'"
                        (click)="elegirLab(f, null)">Ninguno</button>
              }
              @for (lab of laboratorios(); track lab.id) {
                <button type="button" class="toque rounded-lg border-2 px-3 py-1.5 text-sm font-semibold transition"
                        [class]="f.ambiente_id === lab.id ? 'border-marca-500 bg-marca-50 text-marca-700' : 'border-slate-200 hover:border-slate-300'"
                        [style.border-left]="'5px solid ' + lab.color" (click)="elegirLab(f, lab.id)">{{ lab.codigo }}</button>
              }
            </div>
          </div>

          <!-- 3. Datos propios de cada tipo -->
          <div class="rounded-lg border border-slate-200 p-3">
            <p class="mb-2 text-sm font-semibold"><span class="paso">3</span> {{ tipos[f.tipo ?? 'docente'].texto }}</p>
            @switch (f.tipo) {
              @case ('docente') {
                <div class="grid gap-3 sm:grid-cols-2">
                  <div>
                    <span id="at-docente" class="etiqueta">Docente *</span>
                    @if (!f.otroSolicitante) {
                      <app-buscador role="group" aria-labelledby="at-docente" [opciones]="opcionesDocentes()" [valor]="f.docente_id ?? null" (valorChange)="f.docente_id = $event" placeholder="Buscar docente" />
                      <button type="button" class="toque mt-1 text-xs text-acento-texto hover:underline" (click)="f.otroSolicitante = true; f.docente_id = null">No está en la lista</button>
                    } @else {
                      <input class="campo" maxlength="120" [(ngModel)]="f.solicitante" name="solicitante" placeholder="Nombre del docente" aria-labelledby="at-docente">
                      <button type="button" class="toque mt-1 text-xs text-acento-texto hover:underline" (click)="f.otroSolicitante = false; f.solicitante = ''">Buscar en la lista</button>
                    }
                  </div>
                  <div>
                    <span id="at-pedido" class="etiqueta">¿Qué pidió? *</span>
                    <div role="group" aria-labelledby="at-pedido" class="flex flex-wrap gap-1.5">
                      @for (p of pedidos; track p.valor) {
                        <button type="button" class="toque rounded-full border px-3 py-1 text-xs font-medium transition"
                                [class]="f.det.pedido === p.valor ? 'border-sky-500 bg-sky-600 text-white' : 'border-slate-300 text-slate-600 hover:bg-slate-100'"
                                (click)="f.det.pedido = p.valor">{{ p.texto }}</button>
                      }
                    </div>
                  </div>
                  @if (f.det.pedido === pedidoInstalar) {
                    <div class="sm:col-span-2">
                      <label class="etiqueta" for="ticket-software-docente">Programas que pidió <span class="font-normal text-texto-3">(opcional)</span></label>
                      <app-selector-software inputId="ticket-software-docente" etiqueta="Programas que pidió el docente" [catalogo]="catalogoSoftware()"
                                             [valor]="f.det.software_ids ?? []" (valorChange)="f.det.software_ids = $event" />
                    </div>
                  }
                  <div>
                    <label for="at-detalle" class="etiqueta">Detalle del pedido *</label>
                    <textarea id="at-detalle" class="campo" rows="2" maxlength="500" [(ngModel)]="f.descripcion" name="descripcion" placeholder="Ej: necesita el proyector conectado a su laptop"></textarea>
                  </div>
                  <div>
                    <label for="at-solucion" class="etiqueta">Solución</label>
                    <textarea id="at-solucion" class="campo" rows="2" maxlength="1000" [(ngModel)]="f.solucion" name="solucion" placeholder="¿Qué se hizo?"></textarea>
                  </div>
                </div>
              }
              @case ('programas') {
                <div class="grid gap-3 sm:grid-cols-2">
                  <div>
                    <span id="at-accion" class="etiqueta">Acción *</span>
                    <div role="group" aria-labelledby="at-accion" class="flex flex-wrap gap-1.5">
                      @for (a of acciones; track a.valor) {
                        <button type="button" class="toque rounded-full border px-3 py-1 text-xs font-medium transition"
                                [class]="f.det.accion === a.valor ? 'border-indigo-500 bg-indigo-600 text-white' : 'border-slate-300 text-slate-600 hover:bg-slate-100'"
                                (click)="f.det.accion = a.valor">{{ a.texto }}</button>
                      }
                    </div>
                  </div>
                  <div class="sm:col-span-2">
                    <label class="etiqueta" for="ticket-software">Programas *</label>
                    @if (f.det.programas) {
                      <p class="mb-1 text-[13px] text-texto-3">Registro anterior (texto libre): {{ f.det.programas }}</p>
                    }
                    <app-selector-software inputId="ticket-software" [catalogo]="catalogoSoftware()"
                                           [valor]="f.det.software_ids ?? []" (valorChange)="f.det.software_ids = $event" />
                  </div>
                  <div>
                    <span id="at-docente-pidio" class="etiqueta">¿Lo pidió un docente? <span class="font-normal text-slate-400">(opcional)</span></span>
                    <app-buscador role="group" aria-labelledby="at-docente-pidio" [opciones]="opcionesDocentes()" [valor]="f.docente_id ?? null" (valorChange)="f.docente_id = $event" placeholder="Buscar docente" />
                  </div>
                  <div>
                    <label for="at-observacion" class="etiqueta">Observación</label>
                    <textarea id="at-observacion" class="campo" rows="2" maxlength="1000" [(ngModel)]="f.solucion" name="solucion" placeholder="Ej: licencia activada con la cuenta del laboratorio"></textarea>
                  </div>
                </div>
              }
              @case ('preventivo') {
                <span id="at-checklist" class="etiqueta">¿Qué se hizo? *</span>
                <div role="group" aria-labelledby="at-checklist" class="mb-3 grid gap-1.5 sm:grid-cols-3">
                  @for (c of checklist; track c.valor) {
                    <label class="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm hover:bg-slate-50">
                      <input type="checkbox" class="h-4 w-4 accent-emerald-600" [checked]="(f.det.checklist ?? []).includes(c.valor)" (change)="alternarCheck(f, c.valor)">
                      {{ c.texto }}
                    </label>
                  }
                </div>
                <label for="at-observaciones" class="etiqueta">Observaciones</label>
                <textarea id="at-observaciones" class="campo" rows="2" maxlength="1000" [(ngModel)]="f.solucion" name="solucion" placeholder="Ej: se encontró polvo excesivo en SCPC105"></textarea>
                <p class="mt-1 text-xs text-slate-500">El preventivo no cambia el estado de las PCs.</p>
              }
              @case ('correctivo') {
                @if (!f.id) {
                  <p class="rounded-lg bg-marca-50 px-3 py-2 text-sm text-marca-800">
                    Marca las PCs abajo: se abre <b>una ficha por cada PC</b> para registrar sus fallas, la corrección y cómo queda.
                  </p>
                } @else {
                <div class="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label for="at-falla" class="etiqueta">Falla *</label>
                    <textarea id="at-falla" class="campo" rows="2" maxlength="500" [(ngModel)]="f.descripcion" name="descripcion" placeholder="Ej: no enciende / pantalla azul al iniciar"></textarea>
                  </div>
                  <div>
                    <label for="at-diagnostico" class="etiqueta">Diagnóstico</label>
                    <textarea id="at-diagnostico" class="campo" rows="2" maxlength="300" [(ngModel)]="f.det.diagnostico" name="diagnostico" placeholder="Ej: fuente de poder dañada"></textarea>
                  </div>
                  <div class="sm:col-span-2">
                    <label for="at-reparacion" class="etiqueta">Qué se reparó / repuesto</label>
                    <textarea id="at-reparacion" class="campo" rows="2" maxlength="1000" [(ngModel)]="f.solucion" name="solucion" placeholder="Ej: se cambió la fuente por una de 500 W"></textarea>
                  </div>
                </div>
                <p class="mt-2 text-xs text-slate-500">Al editar solo se corrigen los textos. Para cambiar cómo queda la PC, registra un correctivo nuevo o usa el croquis del laboratorio.</p>
                }
              }
              @case ('apertura_lab') {
                @if (!f.id) { <app-checklist-lab class="mb-3" [items]="itemsChecklist(f)" [(respuestas)]="f.checklist" /> }
                <label for="at-observaciones-2" class="etiqueta">Observaciones</label>
                <textarea id="at-observaciones-2" class="campo" rows="2" maxlength="1000" [(ngModel)]="f.solucion" name="solucion" placeholder="Ej: SCPC105 no encendió; el proyector tarda en prender"></textarea>
              }
              @case ('cierre_lab') {
                @if (!f.id) { <app-checklist-lab class="mb-3" [items]="itemsChecklist(f)" [(respuestas)]="f.checklist" /> }
                <label for="at-observaciones-3" class="etiqueta">Observaciones</label>
                <textarea id="at-observaciones-3" class="campo" rows="2" maxlength="1000" [(ngModel)]="f.solucion" name="solucion" placeholder="Ej: quedó una mochila olvidada; se apagó el aire"></textarea>
              }
              @case ('personal') {
                <div class="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label for="at-persona-atendida" class="etiqueta">Persona atendida *</label>
                    <input id="at-persona-atendida" class="campo" maxlength="120" [(ngModel)]="f.det.persona" name="persona" placeholder="Nombre y apellido">
                  </div>
                  <div>
                    <span id="at-tipo-persona" class="etiqueta">Es…</span>
                    <div role="group" aria-labelledby="at-tipo-persona" class="flex flex-wrap gap-1.5">
                      @for (t of tiposPersona; track t.valor) {
                        <button type="button" class="toque rounded-full border px-3 py-1 text-xs font-medium transition"
                                [class]="f.det.tipo_persona === t.valor ? 'border-teal-500 bg-teal-600 text-white' : 'border-slate-300 text-slate-600 hover:bg-slate-100'"
                                (click)="f.det.tipo_persona = t.valor">{{ t.texto }}</button>
                      }
                    </div>
                  </div>
                  <div>
                    <label for="at-facultad" class="etiqueta">Facultad</label>
                    <select id="at-facultad" class="campo" [(ngModel)]="f.det.facultad" name="facultad">
                      <option [ngValue]="undefined">—</option>
                      @for (c of catalogos.carreras(); track c.id) { <option [ngValue]="c.nombre">{{ c.nombre }}</option> }
                    </select>
                  </div>
                  <div>
                    <label for="at-motivo" class="etiqueta">Motivo *</label>
                    <textarea id="at-motivo" class="campo" rows="2" maxlength="500" [(ngModel)]="f.descripcion" name="descripcion" placeholder="Ej: no podía entrar a la plataforma virtual"></textarea>
                  </div>
                  <div class="sm:col-span-2">
                    <label for="at-solucion-2" class="etiqueta">Solución</label>
                    <textarea id="at-solucion-2" class="campo" rows="2" maxlength="1000" [(ngModel)]="f.solucion" name="solucion" placeholder="¿Cómo se le ayudó?"></textarea>
                  </div>
                </div>
              }
            }
          </div>

          <!-- Quick guides of this tipo (new tickets) -->
          @if (!f.id) { <app-guias-sugeridas [categoria]="categoriaGuia(f)" [fallas]="f.tipo === 'correctivo' ? fallasGuia() : []" /> }

          <!-- 4. PCs -->
          @if (f.ambiente_id && f.tipo !== 'personal' && !esLabCompleto(f)) {
            @if (requierePcs(f) || f.verPcs) {
              <div>
                <span id="at-pcs" class="etiqueta flex items-center justify-between">
                  <span><span class="paso">4</span> Marca las PCs{{ requierePcs(f) ? ' *' : ' (opcional)' }}</span>
                  <span class="text-xs font-normal" [class]="f.pcs.length ? 'text-marca-700' : 'text-slate-400'">
                    {{ f.pcs.length ? f.pcs.length + ' PC(s) → ' + f.pcs.length + ' ticket(s)' : requierePcs(f) ? 'Marca al menos una' : 'Ninguna: 1 ticket para el laboratorio' }}
                  </span>
                </span>
                @if (f.tipo === 'correctivo') { <p class="mb-1 text-xs text-slate-500">En un correctivo puedes marcar PCs en mantenimiento, inactivas o de baja (para repararlas).</p> }
                <app-laboratorio-croquis role="group" aria-labelledby="at-pcs" modo="seleccion" [ambienteId]="f.ambiente_id" [seleccion]="f.pcs" (seleccionChange)="f.pcs = $event"
                                         [permitirNoActivas]="f.tipo === 'correctivo'" />
                @if (f.tipo === 'correctivo' && !f.id) {
                  <p class="etiqueta mt-4"><span class="paso">5</span> Ficha de cada PC *</p>
                  <app-fichas-reparacion [pcs]="pcsDe(f)" (fallasCambio)="fallasGuia.set($event)" />
                }
              </div>
            } @else {
              <button type="button" class="btn-fantasma btn-sm text-marca-600" (click)="f.verPcs = true">
                <app-icono nombre="equipo" [tamano]="14" /> Marcar PCs (opcional)
              </button>
            }
          }

          <!-- 5. Colaboradores -->
          <div class="relative">
            <span id="at-colaboradores" class="etiqueta"><span class="paso">{{ f.tipo === 'correctivo' && !f.id ? 6 : 5 }}</span> Colaboradores (quién más ayudó)</span>
            <button id="at-colaboradores-boton" aria-labelledby="at-colaboradores at-colaboradores-boton" type="button" class="campo flex min-h-10 flex-wrap items-center gap-1.5 text-left" (click)="abrirColaboradores()">
              @for (id of f.colaboradores; track id) {
                <span class="chip bg-indigo-100 text-indigo-800">
                  {{ nombres().get(id) ?? '¿?' }}
                  <span role="button" class="-mr-1 rounded-full px-1 hover:bg-indigo-200" (click)="$event.stopPropagation(); alternarColaborador(f, id)" aria-label="Quitar">×</span>
                </span>
              } @empty {
                <span class="text-slate-400">Nadie más: lo hice solo</span>
              }
              <app-icono nombre="siguiente" [tamano]="14" class="ml-auto text-slate-400 transition" [class.rotate-90]="colabAbierto()" />
            </button>
            @if (colabAbierto()) {
              <div class="fixed inset-0 z-10" (click)="colabAbierto.set(false)"></div>
              <div class="absolute inset-x-0 z-20 mt-1 max-h-80 overflow-y-auto rounded-lg border border-slate-200 bg-superficie p-1 shadow-lg">
                <div class="sticky top-0 z-10 bg-superficie p-1">
                  <div class="relative">
                    <app-icono nombre="buscar" [tamano]="15" class="absolute top-1/2 left-2.5 -translate-y-1/2 text-slate-400" />
                    <input #buscarColab class="campo !py-1.5 !pl-8" placeholder="Escribe un nombre para buscar…" maxlength="40" autocomplete="off"
                           [value]="busquedaColab()" (input)="busquedaColab.set(buscarColab.value)"
                           (keydown.enter)="$event.preventDefault(); elegirPrimero(f)" (keydown.escape)="$event.stopPropagation(); $event.preventDefault(); colabAbierto.set(false)">
                  </div>
                </div>
                @for (grupo of gruposPersonal(); track grupo.titulo) {
                  <p class="px-2 pt-2 pb-1 text-[11px] font-semibold tracking-wide text-slate-400 uppercase">{{ grupo.titulo }}</p>
                  @for (p of grupo.personas; track p.id) {
                    <label class="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-slate-100">
                      <input type="checkbox" class="h-4 w-4 accent-indigo-600" [checked]="f.colaboradores.includes(p.id)" (change)="alternarColaborador(f, p.id)">
                      <span class="flex-1">{{ p.nombre_completo }}</span>
                      @if (p.turno_habitual) { <span class="text-xs text-slate-400">{{ nombreTurno[p.turno_habitual] }}</span> }
                    </label>
                  }
                } @empty {
                  <p class="px-2 py-3 text-sm text-slate-400">
                    {{ busquedaColab().trim() ? 'Nadie se llama "' + busquedaColab().trim() + '". Solo puedes elegir personas de la lista.' : 'No hay otros auxiliares ni encargados activos.' }}
                  </p>
                }
                <div class="sticky bottom-0 border-t border-slate-200 bg-superficie p-1.5 text-right">
                  <button type="button" class="btn-primario btn-sm" (click)="colabAbierto.set(false)">Listo</button>
                </div>
              </div>
            }
          </div>

          <!-- Urgente: alerts whoever is on turno now and the Jefe -->
          <label class="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-sm"
                 [class]="f.urgente ? 'border-red-300 bg-red-50 text-red-800' : 'border-slate-200 text-slate-700'">
            <input type="checkbox" class="h-5 w-5 accent-red-600" [(ngModel)]="f.urgente" name="urgente">
            <span><b>Urgente</b> · avisa a quienes están de turno ahora y al jefe</span>
          </label>

          <!-- Prioridad -->
          <div class="flex items-center gap-2 text-sm">
            <label class="text-slate-600" for="prioridad">Prioridad</label>
            <select id="prioridad" class="campo !w-32 !py-1" [(ngModel)]="f.prioridad" name="prioridad">
              <option [ngValue]="1">Alta</option><option [ngValue]="2">Media</option><option [ngValue]="3">Baja</option>
            </select>
          </div>

          <!-- Turno y medio de solicitud (como en Django) -->
          @if (f.tipo !== 'correctivo' || f.id) {
            <div class="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
              <div class="flex items-center gap-2">
                <label class="text-slate-600" for="turno">Turno</label>
                <select id="turno" class="campo !w-48 !py-1" [(ngModel)]="f.turno" name="turno">
                  @if (!f.id) { <option [ngValue]="undefined">Automático (turno abierto u hora)</option> }
                  @for (t of turnosTicket; track t.valor) { <option [ngValue]="t.valor">{{ t.texto }}</option> }
                </select>
              </div>
              <div class="flex items-center gap-2">
                <label class="text-slate-600" for="medio">Medio de solicitud</label>
                <select id="medio" class="campo !w-36 !py-1" [(ngModel)]="f.medio_solicitud" name="medio">
                  @for (m of medios; track m) { <option [ngValue]="m">{{ m }}</option> }
                </select>
              </div>
            </div>
          }
        </form>
      }
      <ng-container pie>
        <button class="btn-secundario" (click)="form.set(null)">Cancelar</button>
        <button class="btn-primario" type="submit" form="form-atencion" [disabled]="guardando()" [appBotonGuardar]="guardando()" [guardado]="guardado()">
          {{ textoGuardar() }}
        </button>
      </ng-container>
    </app-modal>
  `,
  styles: `
    .paso { display: inline-flex; width: 1.15rem; height: 1.15rem; margin-right: 0.25rem; align-items: center; justify-content: center;
            border-radius: 9999px; background: var(--color-marca-600); color: white; font-size: 0.7rem; font-weight: 700; }
  `,
})
export class AtencionesListaComponent implements OnInit {
  private readonly confirmacion = inject(ConfirmacionService);
  /** Lab to filter by when the page opens (shows every author's records) */
  readonly labInicial = input<number | null>(null);
  /** PC to prefill a new correctivo with ("Reportar falla" from the ficha de PC) */
  readonly pcInicial = input<number | null>(null);
  /** Open the new-ticket form as soon as the page loads */
  readonly nuevoInicial = input(false);
  /** Ticket tipo of that new form (Mi turno opens apertura_lab / cierre_lab for its lab) */
  readonly tipoInicial = input<TipoAtencion | null>(null);
  private readonly router = inject(Router);
  protected readonly auth = inject(AuthService);
  private readonly permisos = inject(PermisosService);
  /** Create/edit lab tickets: operation (mi_turno) and atenciones_labs editar */
  protected readonly puedeAtender = computed(() => this.auth.puedeOperar() && this.permisos.puedeEditar('atenciones_labs'));
  /** A plain auxiliar only sees his own tickets (the API filters them too): no "Todos" */
  protected readonly soloPropios = computed(() => this.auth.esAuxiliar() && !this.auth.puedeGestionarAuxiliares());
  /** Delete automatic records and resolve baja requests: team managers with atenciones_labs editar */
  protected readonly gestionaAtenciones = computed(() => this.auth.puedeGestionarAuxiliares() && this.permisos.puedeEditar('atenciones_labs'));
  protected readonly catalogos = inject(CatalogosService);
  private readonly operacion = inject(OperacionService);
  private readonly software = inject(SoftwareService);
  protected readonly notificaciones = inject(NotificacionesService);
  private readonly checklistSrv = inject(ChecklistService);
  /** Active open/close checklist points (A2) */
  protected readonly checklistItems = signal<ChecklistItem[]>([]);
  /** Checklist just saved with problems: each one can become an attention in one tap */
  protected readonly checklistGuardado = signal<LabChecklist | null>(null);
  protected readonly creandoProblema = signal<number | null>(null);

  protected readonly tipos = TIPOS_TICKET;
  protected readonly categorias = CATEGORIAS_TICKET;
  protected readonly subtiposTecnico = SUBTIPOS_TECNICO;
  protected readonly subtiposLaboratorio = SUBTIPOS_LABORATORIO;
  protected readonly colorCategoria = COLOR_CATEGORIA;
  protected readonly pedidos = PEDIDOS_DOCENTE;
  protected readonly acciones = ACCIONES_PROGRAMA;
  protected readonly checklist = CHECKLIST_PREVENTIVO;
  protected readonly resultados = RESULTADOS_CORRECTIVO;
  protected readonly tiposPersona = TIPOS_PERSONA;
  protected readonly textoDe = textoDe;
  protected readonly prioridades = PRIORIDADES;
  protected readonly estados = ESTADOS;
  protected readonly turnosTicket = TURNOS_TICKET;
  protected readonly medios = MEDIOS_SOLICITUD;

  protected readonly lista = signal<Atencion[]>([]);
  /** The ticket list is being fetched */
  protected readonly cargando = signal(false);
  /** Why the last list load failed ('' when it worked) */
  protected readonly error = signal('');
  /** Loading -> error -> empty -> tickets (estado-carga.ts) */
  protected readonly fase = computed(() => faseCarga({ cargando: this.cargando(), error: this.error(), vacio: !this.grupos().length }));
  /** Whether there is anything to export */
  readonly hayTickets = computed(() => this.lista().length > 0);
  /** Active attention templates (G7) that prefill a new ticket */
  protected readonly plantillas = signal<PlantillaAtencion[]>([]);
  /** Software catalogue for the programas picker (B4) */
  protected readonly catalogoSoftware = signal<Software[]>([]);
  protected readonly pedidoInstalar = PEDIDO_INSTALAR;
  protected readonly solicitudes = signal<SolicitudBaja[]>([]);
  protected readonly filtroCategoria = signal<CategoriaTicket | null>(null);
  /** Auxiliares, técnicos y encargados activos (para colaboradores) */
  protected readonly personal = signal<Perfil[]>([]);
  /** Los demás, sin quien está registrando */
  protected readonly companeros = computed(() => this.personal().filter((p) => p.id !== this.auth.perfil()?.id));
  /** Texto para buscar colaboradores (solo filtra: no se puede escribir un nombre que no exista) */
  protected readonly busquedaColab = signal('');
  private readonly buscarColab = viewChild<ElementRef<HTMLInputElement>>('buscarColab');
  /** Fichas de reparación del correctivo nuevo */
  private readonly fichas = viewChild(FichasReparacionComponent);
  /** Compañeros agrupados para la lista desplegable, filtrados por la búsqueda */
  protected readonly gruposPersonal = computed(() => {
    const texto = normalizar(this.busquedaColab().trim());
    const lista = this.companeros().filter((p) => !texto || normalizar(p.nombre_completo).includes(texto));
    return [
      { titulo: 'Auxiliares', personas: lista.filter((p) => p.rol === 'auxiliar') },
      { titulo: 'Técnicos', personas: lista.filter((p) => p.rol === 'tecnico') },
      { titulo: 'Encargados', personas: lista.filter((p) => p.rol === 'encargado') },
    ].filter((g) => g.personas.length);
  });
  protected readonly colabAbierto = signal(false);
  protected readonly nombreTurno: Record<TurnoCodigo, string> = { M: 'Mañana', MD: 'Mediodía', T: 'Tarde', N: 'Noche' };
  protected readonly nombres = computed(() => new Map(this.personal().map((p) => [p.id, p.nombre_completo])));
  protected readonly form = signal<FormTicket | null>(null);
  private readonly resaltado = inject(ResaltadoService);
  protected readonly guardando = signal(false);
  /** The primary button shows "✓ Guardado" for a moment after a save (confirmarGuardado) */
  protected readonly guardado = signal(false);
  protected readonly abiertos = signal(new Set<string>());
  /** Record whose printable ticket is open */
  protected readonly ticketAbierto = signal<Grupo | null>(null);
  /** Ticket being cloned into other labs */
  protected readonly clonando = signal<Atencion | null>(null);
  /** Lab → Soporte bridge: the group being escalated, its técnico and note */
  private readonly soporte = inject(SoporteService);
  protected readonly escalando = signal<Grupo | null>(null);
  protected readonly tecnicos = signal<UsuarioSoporte[]>([]);
  protected readonly tecnicoEscalar = signal<number | null>(null);
  protected readonly notaEscalar = signal('');
  /** "Apliqué esta guía" in the escalation dialog (B3) */
  protected readonly guiaEscalar = signal<number | null>(null);
  /** Fallas marked in the repair fichas of a new correctivo: they drive the suggested guides */
  protected readonly fallasGuia = signal<number[]>([]);
  protected readonly escalada = escaladaPendiente;

  /** Latest "Devolver al lab" from Soporte, while the ticket is back in the lab (no Soporte link) */
  private readonly devueltaCache = new WeakMap<Atencion, { texto: string; motivo: string; titulo: string } | null>();
  protected devuelta(t: Atencion): { texto: string; motivo: string; titulo: string } | null {
    if (this.devueltaCache.has(t)) return this.devueltaCache.get(t) ?? null;
    const lista = t.soporte_id ? [] : devoluciones(t.detalles);
    const ultima = lista.at(-1);
    const valor = ultima
      ? {
          texto: textoDevolucion(lista),
          motivo: ultima.motivo,
          titulo: `Devuelto por ${ultima.por || 'Soporte'} el ${formatoFecha(ultima.en, 'fechaHora')}`,
        }
      : null;
    this.devueltaCache.set(t, valor);
    return valor;
  }
  protected readonly motivoEscalada = MOTIVO_BLOQUEO_ESCALADA;
  /** Grupo que se está editando (para saber qué PCs agregar o quitar) */
  private grupoEditado: Grupo | null = null;

  protected filtroLab: number | null = null;
  protected filtroTurno: TurnoCodigo | null = null;
  protected filtroMedio: MedioSolicitud | null = null;
  /** Por defecto, el auxiliar ve sus tickets (los que registró y en los que colaboró) */
  protected soloMios = this.auth.esAuxiliar();
  protected desde = '';
  protected hasta = '';

  protected readonly laboratorios = computed(() => this.catalogos.laboratorios());
  protected readonly opcionesDocentes = computed<OpcionBuscador[]>(() =>
    this.catalogos.docentesActivos().map((d) => ({ id: d.id, texto: `${d.apellidos} ${d.nombres}` })));

  /** Lista filtrada por categoría */
  protected readonly filtrados = computed(() => {
    const c = this.filtroCategoria();
    return c ? this.lista().filter((a) => TIPOS_TICKET[a.tipo]?.categoria === c) : this.lista();
  });

  /** Tickets que registré y en los que colaboré (filtro "Míos") */
  protected readonly cuentaMia = computed(() => {
    const yo = this.auth.perfil()?.id;
    const l = this.filtrados();
    return { registre: l.filter((a) => a.auxiliar_id === yo).length, colabore: l.filter((a) => this.colaboreEn(a)).length };
  });

  /** Tickets agrupados por lote (los sueltos van solos), en el orden de la lista */
  protected readonly grupos = computed<Grupo[]>(() => {
    const mapa = new Map<string, Atencion[]>();
    for (const a of this.filtrados()) {
      const clave = a.lote ?? `id-${a.id}`;
      mapa.set(clave, [...(mapa.get(clave) ?? []), a]);
    }
    return [...mapa].map(([clave, tickets]) => {
      tickets.sort((x, y) => (x.pc?.etiqueta ?? '').localeCompare(y.pc?.etiqueta ?? '', 'es', { numeric: true }));
      const resueltos = tickets.filter((t) => t.estado === 'resuelto').length;
      const estado: EstadoAtencion = resueltos === tickets.length ? 'resuelto'
        : tickets.some((t) => t.estado === 'en_proceso') ? 'en_proceso' : 'pendiente';
      return { clave, tickets, primero: tickets[0], estado, resueltos };
    });
  });

  ngOnInit(): void {
    const lab = this.labInicial();
    if (lab) {
      this.filtroLab = lab;
      this.soloMios = this.soloPropios();
    }
    void this.cargar();
    if (this.nuevoInicial() && this.puedeAtender()) {
      const tipo = this.tipoInicial();
      if (tipo) this.abrirLabCompleto(tipo);
      else this.reportarFalla(this.pcInicial());
      // Drop ?nuevo/?pc/?tipo so a reload does not open the form again
      void this.router.navigate([], { queryParams: { nuevo: null, pc: null, tipo: null }, queryParamsHandling: 'merge', replaceUrl: true });
    }
    this.operacion.listarPersonalOperacion().then((l) => this.personal.set(l)).catch(() => this.personal.set([]));
    this.software.plantillas(true).then((l) => this.plantillas.set(l)).catch(() => this.plantillas.set([]));
    this.software.listar().then((l) => this.catalogoSoftware.set(l)).catch(() => this.catalogoSoftware.set([]));
    this.checklistSrv.items().then((l) => this.checklistItems.set(l)).catch(() => this.checklistItems.set([]));
  }

  /** Guide category of the form's tipo (cambio_estado has none) */
  protected categoriaGuia(f: FormTicket): CategoriaGuia | null {
    return f.tipo && f.tipo !== 'cambio_estado' ? f.tipo : null;
  }

  /** Guide category of a saved ticket (the escalation dialog) */
  protected categoriaGuiaTicket(a: Atencion): CategoriaGuia | null {
    return a.tipo && a.tipo !== 'cambio_estado' ? a.tipo : null;
  }

  /** Checklist points of an open/close ticket */
  protected itemsChecklist(f: FormTicket): ChecklistItem[] {
    const tipo = f.tipo === 'apertura_lab' ? 'apertura' : 'cierre';
    return this.checklistItems().filter((i) => i.tipo === tipo);
  }

  /** Problems of the saved checklist */
  protected problemas(c: LabChecklist) {
    return c.respuestas.filter((r) => !r.ok);
  }

  /** One tap: the problem becomes a pending lab attention (prefilled from the point and its note) */
  protected async problemaAAtencion(c: LabChecklist, respuestaId: number): Promise<void> {
    this.creandoProblema.set(respuestaId);
    try {
      const creada = await this.checklistSrv.problemaAAtencion(c.id, respuestaId);
      this.checklistGuardado.set({
        ...c, respuestas: c.respuestas.map((r) => (r.id === respuestaId ? { ...r, atencion_id: creada.id } : r)),
      });
      this.notificaciones.exito(`Atención #${creada.id} creada como pendiente.`);
      await this.cargar();
    } catch (e) {
      this.notificaciones.error(e, 'No se creó la atención');
    } finally {
      this.creandoProblema.set(null);
    }
  }

  protected det(a: Atencion): DetallesTicket {
    return (a.detalles ?? {}) as DetallesTicket;
  }

  /** "Estudiante · Medicina" */
  protected datosPersona(a: Atencion): string {
    const d = this.det(a);
    return [textoDe(TIPOS_PERSONA, d.tipo_persona), d.facultad].filter(Boolean).join(' · ');
  }

  protected etiquetaSolucion(tipo: TipoAtencion): string {
    if (tipo === 'correctivo') return 'Reparación:';
    if (tipo === 'cambio_estado') return 'Qué se hizo / motivo:';
    if (tipo === 'docente' || tipo === 'personal') return 'Solución:';
    return 'Observación:';
  }

  /** En un lote de correctivos, ¿cada PC tiene una ficha distinta? */
  protected fichasDistintas(g: Grupo): boolean {
    const p = g.primero;
    return g.tickets.length > 1 && g.tickets.some((t) =>
      t.descripcion !== p.descripcion || this.det(t).resultado !== this.det(p).resultado || (t.pieza ?? '') !== (p.pieza ?? ''));
  }

  protected abrirColaboradores(): void {
    this.busquedaColab.set('');
    this.colabAbierto.set(!this.colabAbierto());
    // Foco en el buscador para escribir directo
    setTimeout(() => this.buscarColab()?.nativeElement.focus());
  }

  /** Enter en el buscador: marca al primero que coincide */
  protected elegirPrimero(f: FormTicket): void {
    const primero = this.gruposPersonal()[0]?.personas[0];
    if (!primero) return;
    if (!f.colaboradores.includes(primero.id)) this.alternarColaborador(f, primero.id);
    this.busquedaColab.set('');
  }

  /** ¿Estoy como colaborador (no como quien lo registró)? */
  protected colaboreEn(a: Atencion): boolean {
    const yo = this.auth.perfil()?.id;
    return !!yo && a.auxiliar_id !== yo && (a.colaboradores ?? []).includes(yo);
  }

  protected esLabCompleto(f: FormTicket): boolean {
    return !!f.tipo && TIPOS_LAB_COMPLETO.includes(f.tipo);
  }

  protected requierePcs(f: FormTicket): boolean {
    return !!f.tipo && TIPOS_CON_PC.includes(f.tipo);
  }

  protected alternarColaborador(f: FormTicket, id: string): void {
    f.colaboradores = f.colaboradores.includes(id) ? f.colaboradores.filter((c) => c !== id) : [...f.colaboradores, id];
  }

  protected alternarCheck(f: FormTicket, valor: string): void {
    const lista = f.det.checklist ?? [];
    f.det.checklist = lista.includes(valor) ? lista.filter((c) => c !== valor) : [...lista, valor];
  }

  protected nombresColaboradores(a: Atencion): string {
    return (a.colaboradores ?? []).map((id) => this.nombres().get(id)?.split(' ')[0] ?? '¿?').join(', ');
  }

  protected nombresCompletosColaboradores(a: Atencion): string {
    return (a.colaboradores ?? []).map((id) => this.nombres().get(id) ?? '¿?').join(', ');
  }

  protected clonable(g: Grupo): boolean {
    return TIPOS_CLONABLES.includes(g.primero.tipo);
  }

  /** Prints only the ticket (print CSS in styles.css hides the rest of the page) */
  protected imprimir(): void {
    document.body.classList.add('imprimiendo');
    window.addEventListener('afterprint', () => document.body.classList.remove('imprimiendo'), { once: true });
    window.print();
  }

  /**
   * Creates one lab-level copy per chosen lab (Django `lab_clonar`), in a single
   * bulk request: same type, details, requester and collaborators; texts and
   * priority as edited. Copies belong to the current shift and the copier.
   */
  protected async clonar(origen: Atencion, datos: DatosClonado): Promise<void> {
    const copia: Partial<Atencion> = {
      tipo: origen.tipo,
      alcance: 'individual',
      descripcion: datos.descripcion,
      solucion: datos.solucion || null,
      detalles: origen.detalles ?? {},
      prioridad: datos.prioridad,
      docente_id: origen.docente_id,
      solicitante: origen.solicitante,
      colaboradores: origen.colaboradores ?? [],
      medio_solicitud: origen.medio_solicitud,
      estado: 'resuelto',
      resuelto_por: this.auth.perfil()?.id ?? null,
      resuelto_en: new Date().toISOString(),
      turno_trabajo_id: this.operacion.turnoActual()?.id ?? null,
      pc_id: null,
      lote: null,
    };
    this.guardando.set(true);
    try {
      const creados = await this.operacion.crearAtenciones(datos.laboratorios.map((ambiente_id) => ({ ...copia, ambiente_id })));
      const n = creados.length;
      this.notificaciones.exito(`${n === 1 ? '1 copia creada' : n + ' copias creadas'}. Edita cada una para diferenciarla.`);
      this.clonando.set(null);
      await this.cargar();
    } catch (e) {
      this.notificaciones.error(e, 'No se pudo clonar');
    } finally {
      this.guardando.set(false);
    }
  }

  protected solicitante(a: Atencion): string {
    if (a.docente) return `${a.docente.apellidos} ${a.docente.nombres}`;
    return a.solicitante ?? '';
  }

  protected async cargar(): Promise<void> {
    const filtro: FiltroOperacion = {
      participante: this.soloMios ? this.auth.perfil()?.id : undefined, desde: this.desde || undefined, hasta: this.hasta || undefined, ambienteId: this.filtroLab,
      turno: this.filtroTurno, medio: this.filtroMedio,
    };
    // If a filter changes before the response arrives, the stale one is discarded
    const n = ++this.consulta;
    this.cargando.set(true);
    try {
      const [lista, solicitudes] = await Promise.all([this.operacion.listarAtenciones(filtro), this.operacion.solicitudesBaja()]);
      if (n !== this.consulta) return;
      this.lista.set(lista);
      this.solicitudes.set(solicitudes);
      this.error.set('');
    } catch (e) {
      if (n === this.consulta) this.error.set(e instanceof Error ? e.message : String(e));
    } finally {
      if (n === this.consulta) this.cargando.set(false);
    }
  }

  /** Enter inside a text field does not save a half-filled ticket (it is saved with the button) */
  protected evitarEnvioConEnter(evento: Event): void {
    const destino = evento.target as HTMLElement;
    if (destino.tagName === 'INPUT') evento.preventDefault();
  }

  /** Number of the latest list request */
  private consulta = 0;

  protected alternar(clave: string): void {
    this.abiertos.update((s) => {
      const n = new Set(s);
      if (!n.delete(clave)) n.add(clave);
      return n;
    });
  }

  /** How many filters (other than "Míos/Todos") narrow the list */
  protected cuentaFiltros(): number {
    return [this.filtroCategoria(), this.filtroLab, this.filtroTurno, this.filtroMedio, this.desde, this.hasta].filter((f) => f !== null && f !== '').length;
  }

  /** Filter bar: plain fields + signals, so it is rebuilt on every check (a handful of options) */
  protected filtrosBarra(): FiltroBarra[] {
    return [
      { clave: 'categoria', etiqueta: 'Categoría', valor: this.filtroCategoria(), textoTodos: 'Todas',
        opciones: [...this.categorias.map((c) => ({ valor: c.valor, texto: c.texto })), { valor: 'sistema', texto: 'Cambios de estado' }] },
      { clave: 'laboratorio', etiqueta: 'Laboratorio', valor: this.filtroLab,
        opciones: this.laboratorios().map((l) => ({ valor: l.id, texto: l.codigo })) },
      { clave: 'turno', etiqueta: 'Turno', valor: this.filtroTurno, opciones: this.turnosTicket.map((t) => ({ valor: t.valor, texto: t.texto })) },
      { clave: 'medio', etiqueta: 'Medio', valor: this.filtroMedio, opciones: this.medios.map((m) => ({ valor: m, texto: m })) },
    ];
  }

  protected chipsFechas(): ChipFiltro[] {
    return chipsRango({ desde: this.desde || null, hasta: this.hasta || null }, fechaActual(environment.zonaHoraria));
  }

  protected elegirFiltro(clave: string, valor: ValorFiltro): void {
    if (clave === 'categoria') return this.filtroCategoria.set(valor as CategoriaTicket | null);
    if (clave === 'laboratorio') this.filtroLab = valor as number | null;
    if (clave === 'turno') this.filtroTurno = valor as TurnoCodigo | null;
    if (clave === 'medio') this.filtroMedio = valor as MedioSolicitud | null;
    void this.cargar();
  }

  protected quitarFecha(clave: string): void {
    if (clave !== 'fecha') return;
    this.desde = '';
    this.hasta = '';
    void this.cargar();
  }

  /** Row actions per group, cached per group object (groups are rebuilt when the data changes) */
  private readonly accionesCache = new WeakMap<Grupo, AccionFila[]>();
  protected accionesDe(g: Grupo): AccionFila[] {
    let acciones = this.accionesCache.get(g);
    if (!acciones) {
      const automatico = g.primero.tipo === 'cambio_estado';
      const atiende = this.puedeAtender();
      const escalada = g.tickets.some(escaladaPendiente);
      acciones = [
        { clave: 'ver', texto: 'Ver ticket', icono: 'imprimir', titulo: 'Ver e imprimir ticket' },
        { clave: 'resolver', texto: 'Marcar resuelto', icono: 'check', oculta: automatico || !atiende || g.estado === 'resuelto',
          deshabilitada: escalada, titulo: escalada ? MOTIVO_BLOQUEO_ESCALADA : undefined },
        { clave: 'escalar', texto: 'Escalar a Soporte', icono: 'usuarios', oculta: !puedeEscalar(g.tickets, atiende) },
        { clave: 'editar', texto: 'Editar', icono: 'editar', oculta: automatico || !atiende },
        { clave: 'clonar', texto: 'Clonar en otros laboratorios', icono: 'copiar', oculta: !atiende || !this.clonable(g) },
        // The automatic state-change record is never edited; only admin/encargado deletes it.
        // Other tickets: the author, or admin/encargado (same rule as the API)
        { clave: 'eliminar', texto: 'Eliminar', icono: 'eliminar', peligro: true,
          oculta: automatico ? !this.gestionaAtenciones() : !atiende || !(this.gestionaAtenciones() || this.esMio(g)) },
      ];
      this.accionesCache.set(g, acciones);
    }
    return acciones;
  }

  /** Every ticket of the group was registered by the session */
  private esMio(g: Grupo): boolean {
    const yo = this.auth.perfil()?.id;
    return !!yo && g.tickets.every((t) => t.auxiliar_id === yo);
  }

  protected accion(clave: string, g: Grupo): void {
    if (clave === 'ver') this.ticketAbierto.set(g);
    else if (clave === 'resolver') void this.estadoGrupo(g, 'resuelto');
    else if (clave === 'editar') this.editar(g);
    else if (clave === 'clonar') this.clonando.set(g.primero);
    else if (clave === 'escalar') this.abrirEscalar(g);
    else if (clave === 'eliminar') void this.eliminarGrupo(g);
  }

  protected hayFiltros(): boolean {
    return this.cuentaFiltros() > 0;
  }

  /** Back to every ticket of the chosen scope ("Míos"/"Todos" is kept) */
  protected limpiarFiltros(): void {
    this.filtroCategoria.set(null);
    this.filtroLab = null;
    this.filtroTurno = null;
    this.filtroMedio = null;
    this.desde = '';
    this.hasta = '';
    void this.cargar();
  }

  /** Opens the new-ticket form (also triggered from the page header) */
  nuevo(): void {
    this.grupoEditado = null;
    this.colabAbierto.set(false);
    this.form.set({
      categoria: 'docente', tipo: 'docente', det: {}, prioridad: 2, estado: 'resuelto', urgente: false,
      ambiente_id: this.filtroLab, docente_id: null, solicitante: '', descripcion: '', solucion: '',
      turno_trabajo_id: this.operacion.turnoActual()?.id ?? null, medio_solicitud: 'Presencial',
      pcs: [], colaboradores: [], verPcs: false, otroSolicitante: false, checklist: {},
    });
  }

  /** New ticket for one PC: a correctivo (its repair sheet) with lab and PC already chosen */
  private reportarFalla(pcId: number | null): void {
    this.nuevo();
    const f = this.form();
    if (!f || !pcId) return;
    this.elegirCategoria(f, 'tecnico');
    this.elegirTipo(f, 'correctivo');
    f.pcs = [pcId];
    f.verPcs = true;
    this.form.set({ ...f });
  }

  /** New open/close ticket of the filtered lab, with all its active PCs marked */
  private abrirLabCompleto(tipo: TipoAtencion): void {
    this.nuevo();
    const f = this.form();
    if (!f) return;
    this.elegirCategoria(f, 'laboratorio');
    this.elegirTipo(f, tipo);
    if (f.ambiente_id) this.elegirLab(f, f.ambiente_id);
    this.form.set({ ...f });
  }

  /** Ficha de la PC of a ticket (null without PC or lab) */
  protected rutaFicha(t: Atencion): string[] | null {
    return t.pc_id && t.ambiente?.codigo ? rutaFichaPc(t.ambiente.codigo, t.pc_id) : null;
  }

  protected elegirCategoria(f: FormTicket, categoria: FormTicket['categoria']): void {
    f.categoria = categoria;
    const tipo: TipoAtencion = categoria === 'tecnico' ? (['programas', 'preventivo', 'correctivo'].includes(f.tipo!) ? f.tipo! : 'programas')
      : categoria === 'laboratorio' ? (this.esLabCompleto(f) ? f.tipo! : 'apertura_lab') : categoria;
    this.elegirTipo(f, tipo);
  }

  /** Cambiar de tipo limpia los datos propios del formulario anterior */
  protected elegirTipo(f: FormTicket, tipo: TipoAtencion): void {
    if (f.tipo !== tipo) f.det = {};
    f.tipo = tipo;
    if (tipo === 'programas') f.det.accion ??= 'instalar';
    // Open / close lab goes without PCs
    if (this.esLabCompleto(f)) f.pcs = [];
    // Fuera de un correctivo, las PCs que no estén activas se desmarcan
    if (tipo !== 'correctivo') {
      const activas = new Set(this.catalogos.pcs().filter((pc) => pc.estado === 'operativa').map((pc) => pc.id));
      f.pcs = f.pcs.filter((id) => activas.has(id));
    }
  }

  /**
   * Prefills a new ticket from a template: tipo, texts and turno. Where the
   * form builds the description itself (programas: acción + programa;
   * preventivo: checklist), the template text goes to the matching field.
   */
  protected aplicarPlantilla(f: FormTicket, p: PlantillaAtencion): void {
    const categoria = TIPOS_TICKET[p.tipo].categoria;
    if (categoria !== 'sistema') this.elegirCategoria(f, categoria);
    this.elegirTipo(f, p.tipo);
    if (p.tipo === 'programas') {
      // The template text names the programs: pick the catalogue ones it mentions
      const ids = p.descripcion ? idsEnTexto(p.descripcion, this.catalogoSoftware()) : [];
      if (ids.length) f.det.software_ids = ids;
      f.det.accion ??= 'instalar';
      if (p.solucion) f.solucion = p.solucion;
    } else if (p.tipo === 'preventivo') {
      const texto = [p.descripcion, p.solucion].filter(Boolean).join(' — ');
      if (texto) f.solucion = texto.slice(0, 1000);
    } else {
      if (p.descripcion) f.descripcion = p.descripcion;
      if (p.solucion) f.solucion = p.solucion;
    }
    if (p.turno) f.turno = p.turno;
    this.notificaciones.exito(`Plantilla "${p.nombre}" aplicada: revisa y completa el resto.`);
  }

  protected elegirLab(f: FormTicket, id: number | null): void {
    if (f.ambiente_id !== id) f.pcs = [];
    f.ambiente_id = id;
  }

  /** Edita el grupo completo: datos y PCs */
  protected editar(g: Grupo): void {
    const a = g.primero;
    const categoria = TIPOS_TICKET[a.tipo].categoria;
    this.form.set({
      ...a,
      categoria: categoria === 'sistema' ? 'tecnico' : categoria,
      det: { ...(a.detalles as DetallesTicket) },
      pcs: g.tickets.map((t) => t.pc_id).filter((id): id is number => id !== null),
      colaboradores: [...(a.colaboradores ?? [])],
      verPcs: g.tickets.some((t) => t.pc_id !== null),
      otroSolicitante: !a.docente_id && !!a.solicitante && a.tipo === 'docente',
      checklist: {},
    });
    this.grupoEditado = g;
  }

  protected textoGuardar(): string {
    const f = this.form();
    if (!f || f.id) return 'Guardar';
    const n = Math.max(f.pcs.length, 1);
    if (f.tipo === 'correctivo') return n > 1 ? `Guardar ${n} fichas` : 'Guardar ficha';
    return n > 1 ? `Guardar ${n} tickets` : 'Guardar ticket';
  }

  /** Valida el formulario según el tipo; devuelve el aviso o null si está bien */
  private validar(f: FormTicket): string | null {
    const d = f.det;
    if (f.tipo !== 'personal' && !f.ambiente_id) return 'Elige el laboratorio.';
    if (this.requierePcs(f) && !f.pcs.length) return 'Marca al menos una PC en el croquis.';
    if (this.esLabCompleto(f) && !f.id) {
      const n = faltantes(this.itemsChecklist(f), f.checklist);
      if (n) return n === 1 ? 'Falta 1 punto del checklist.' : `Faltan ${n} puntos del checklist.`;
    }
    switch (f.tipo) {
      case 'docente':
        if (!f.docente_id && !f.solicitante?.trim()) return 'Indica el docente.';
        if (!d.pedido) return 'Elige qué pidió el docente.';
        if (d.pedido === PEDIDO_INSTALAR) {
          const aviso = validarProgramas(d.software_ids ?? [], false);
          if (aviso) return aviso;
        }
        return (f.descripcion?.trim().length ?? 0) < 3 ? 'Escribe el detalle del pedido.' : null;
      case 'programas':
        if (!d.accion) return 'Elige la acción (instalar, actualizar…).';
        // An old ticket keeps its free text; a new one names catalogue programs
        return validarProgramas(d.software_ids ?? [], !d.programas?.trim());
      case 'preventivo':
        return d.checklist?.length ? null : 'Marca al menos una tarea del preventivo.';
      case 'correctivo':
        // Nuevo: cada ficha se valida sola; al editar solo hay textos
        if (!f.id) {
          const fichas = this.fichas();
          if (fichas) return fichas.validar();
          // Hay PCs marcadas pero la ficha no se mostró: no culpar a la selección
          return f.pcs.length ? 'No se pudo abrir la ficha de reparación. Recarga la página (Ctrl+F5) e inténtalo de nuevo.'
            : 'Marca al menos una PC en el croquis.';
        }
        return (f.descripcion?.trim().length ?? 0) < 3 ? 'Describe la falla.' : null;
      case 'personal':
        if ((d.persona?.trim().length ?? 0) < 3) return 'Escribe el nombre de la persona atendida.';
        return (f.descripcion?.trim().length ?? 0) < 3 ? 'Escribe el motivo.' : null;
      default:
        return null;
    }
  }

  /** Catalogue names of a ticket's programs ('' without any) */
  protected programas(ids: number[] | undefined): string {
    return ids?.length ? nombresProgramas(ids, this.catalogoSoftware()).join(', ') : '';
  }

  /** Motivo que se guarda (en programas y preventivo se arma solo) */
  private descripcionDe(f: FormTicket): string {
    const d = f.det;
    if (f.tipo === 'programas') {
      return descripcionProgramas(textoDe(ACCIONES_PROGRAMA, d.accion), d.software_ids ?? [], this.catalogoSoftware(), d.programas ?? '');
    }
    if (f.tipo === 'preventivo') return `Preventivo: ${(d.checklist ?? []).map((c) => textoDe(CHECKLIST_PREVENTIVO, c)).join(', ')}`.slice(0, 500);
    if (this.esLabCompleto(f)) {
      const lab = this.laboratorios().find((l) => l.id === f.ambiente_id)?.codigo ?? '';
      return `${f.tipo === 'apertura_lab' ? 'Apertura' : 'Cierre'} de ${lab}`.trim();
    }
    return f.descripcion?.trim() ?? '';
  }

  protected async guardar(): Promise<void> {
    const f = this.form();
    if (!f) return;
    const aviso = this.validar(f);
    if (aviso) {
      this.notificaciones.aviso(aviso);
      return;
    }
    // Correctivo nuevo: las fichas se guardan juntas (un ticket por PC y su cambio de estado)
    if (f.tipo === 'correctivo' && !f.id) {
      await this.guardarFichas(f);
      return;
    }
    // Las PCs solo valen con laboratorio y, en atención a docente, si se abrió el croquis
    if (!f.ambiente_id || f.tipo === 'personal' || this.esLabCompleto(f) || (!this.requierePcs(f) && !f.verPcs)) f.pcs = [];
    // Detalles sin espacios sobrantes ni textos vacíos
    const det = detallesConProgramas(f.tipo, Object.fromEntries(Object.entries(f.det)
      .map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v])
      .filter(([, v]) => v !== '' && v !== undefined && v !== null)) as DetallesTicket);
    const comun: Partial<Atencion> = {
      ambiente_id: f.ambiente_id,
      tipo: f.tipo ?? 'docente',
      alcance: f.pcs.length > 1 ? 'grupal' : 'individual',
      descripcion: this.descripcionDe(f),
      solucion: f.solucion?.trim() || null,
      detalles: det as Record<string, unknown>,
      prioridad: f.prioridad ?? 2,
      docente_id: f.tipo === 'docente' || f.tipo === 'programas' ? f.docente_id ?? null : null,
      solicitante: f.tipo === 'personal' ? det.persona ?? null : f.tipo === 'docente' && f.otroSolicitante ? f.solicitante?.trim() || null : null,
      colaboradores: f.colaboradores,
      // Un ticket se registra cuando el trabajo ya se hizo: siempre queda resuelto
      estado: 'resuelto',
      resuelto_por: f.resuelto_por ?? this.auth.perfil()?.id ?? null,
      resuelto_en: f.resuelto_en ?? new Date().toISOString(),
      medio_solicitud: f.medio_solicitud ?? 'Presencial',
      urgente: f.urgente ?? false,
      // Without a turno the DB takes the open shift's, or the one of the ticket time
      ...(f.turno ? { turno: f.turno } : {}),
    };

    this.guardando.set(true);
    try {
      let creados: { id: number; pc_id: number | null }[];
      if (f.id && this.grupoEditado) {
        creados = await this.guardarEdicion(this.grupoEditado, f.pcs, comun);
      } else {
        const lote = f.pcs.length > 1 ? crypto.randomUUID() : null;
        const pcs: (number | null)[] = f.pcs.length ? f.pcs : [null];
        creados = await this.operacion.crearAtenciones(pcs.map((pc_id) => ({
          ...comun, pc_id, lote, turno_trabajo_id: f.turno_trabajo_id ?? null,
        })));
      }
      const n = Math.max(f.pcs.length, 1);
      if (!f.id && this.esLabCompleto(f) && creados.length) await this.guardarChecklist(f, creados[0].id);
      this.notificaciones.exito(f.id ? 'Ticket actualizado.' : n > 1 ? `${n} tickets guardados.` : 'Ticket guardado.');
      await confirmarGuardado(this.guardado);
      this.form.set(null);
      this.grupoEditado = null;
      await Promise.all([this.cargar(), this.catalogos.recargar('ambiente_pcs')]);
      this.resaltado.marcar('atenciones-lab', f.id ?? creados[0]?.id);
    } catch (e) {
      this.notificaciones.error(e, 'No se guardó');
    } finally {
      this.guardando.set(false);
    }
  }

  /** Stores the checklist with the first ticket of the lote; with problems, offers turning them into attentions */
  private async guardarChecklist(f: FormTicket, atencionId: number): Promise<void> {
    const items = this.itemsChecklist(f);
    if (!items.length) return;
    try {
      const guardado = await this.checklistSrv.guardar(atencionId, items.map((i) => ({
        item_id: i.id, ok: f.checklist[i.id]?.ok === true, nota: f.checklist[i.id]?.nota.trim() || null,
      })));
      if (guardado.respuestas.some((r) => !r.ok)) this.checklistGuardado.set(guardado);
    } catch (e) {
      this.notificaciones.error(e, 'El ticket se guardó, pero no el checklist');
    }
  }

  /** PCs marcadas, en el orden en que se marcaron (para las fichas) */
  protected pcsDe(f: FormTicket): AmbientePc[] {
    const porId = new Map(this.catalogos.pcs().map((pc) => [pc.id, pc]));
    return f.pcs.map((id) => porId.get(id)).filter((pc): pc is AmbientePc => !!pc);
  }

  private async guardarFichas(f: FormTicket): Promise<void> {
    const fichas = this.fichas();
    if (!fichas) return;
    this.guardando.set(true);
    try {
      const n = await this.operacion.registrarReparaciones(fichas.datos(), f.colaboradores, f.prioridad ?? 2);
      const bajas = fichas.datos().filter((x) => x.estado_final === 'baja').length;
      this.notificaciones.exito(`${n === 1 ? 'Ficha guardada' : n + ' fichas guardadas'}.${bajas ? ` ${bajas} PC(s) de baja: saldrán en tu cierre de turno.` : ''}`);
      await confirmarGuardado(this.guardado);
      this.form.set(null);
      this.grupoEditado = null;
      await Promise.all([this.cargar(), this.catalogos.recargar('ambiente_pcs')]);
    } catch (e) {
      this.notificaciones.error(e, 'No se guardaron las fichas');
    } finally {
      this.guardando.set(false);
    }
  }

  /** Actualiza el grupo: cambia los datos comunes, agrega las PCs nuevas y quita las desmarcadas */
  private async guardarEdicion(g: Grupo, pcs: number[], comun: Partial<Atencion>): Promise<{ id: number; pc_id: number | null }[]> {
    const lote = g.primero.lote ?? (pcs.length > 1 ? crypto.randomUUID() : null);
    const actuales = new Map(g.tickets.map((t) => [t.pc_id, t]));
    const quitar = g.tickets.filter((t) => t.pc_id !== null && !pcs.includes(t.pc_id));
    // Si se quitaron todas las PCs, el primer ticket queda como ticket del laboratorio
    const conservar = pcs.length ? g.tickets.filter((t) => t.pc_id !== null && pcs.includes(t.pc_id)) : [g.primero];
    // Editing never touches each ticket's state (pending/resolved)
    const { estado: _estado, resuelto_por: _por, resuelto_en: _en, ...datos } = comun;
    const cambios: Partial<Atencion> = { ...datos, lote, ...(pcs.length ? {} : { pc_id: null }) };
    if (g.primero.tipo === 'correctivo' && conservar.length > 1) {
      // Correctivo: each PC has its own repair card (fault, diagnosis, result). The edited texts are
      // the first one's; the others only get the common data
      const { descripcion: _d, solucion: _s, detalles: _det, ...comunes } = cambios;
      const primero = conservar.find((t) => t.id === g.primero.id);
      if (primero) await this.operacion.actualizarAtenciones([primero.id], cambios);
      await this.operacion.actualizarAtenciones(conservar.filter((t) => t !== primero).map((t) => t.id), comunes);
    } else {
      await this.operacion.actualizarAtenciones(conservar.map((t) => t.id), cambios);
    }
    const nuevas = pcs.filter((id) => !actuales.has(id));
    const creados = await this.operacion.crearAtenciones(nuevas.map((pc_id) => ({ ...comun, pc_id, lote, turno_trabajo_id: g.primero.turno_trabajo_id })));
    const borrar = quitar.filter((t) => !conservar.includes(t)).map((t) => t.id);
    // Ticket sin PC que pasa a tener PCs: se reemplaza por los de cada PC
    if (pcs.length && g.primero.pc_id === null) borrar.push(g.primero.id);
    if (borrar.length) await this.operacion.eliminarAtenciones(borrar);
    else await this.operacion.refrescar();
    return [...conservar.map((t) => ({ id: t.id, pc_id: t.pc_id })), ...creados];
  }

  private abrirEscalar(g: Grupo): void {
    this.tecnicoEscalar.set(null);
    this.notaEscalar.set('');
    this.guiaEscalar.set(null);
    this.escalando.set(g);
    if (!this.tecnicos().length) void this.cargarTecnicos();
  }

  /** Active Técnicos and Jefes (GET /api/usuarios), the same picker as Pendientes de Soporte */
  private async cargarTecnicos(): Promise<void> {
    try {
      this.tecnicos.set(await this.soporte.usuarios());
    } catch (e) {
      this.notificaciones.error(e, 'No se pudo cargar la lista de técnicos');
    }
  }

  protected async escalar(g: Grupo): Promise<void> {
    if (this.guardando()) return;
    this.guardando.set(true);
    try {
      await this.operacion.escalarASoporte(g.primero.id, this.tecnicoEscalar(), this.notaEscalar(), this.guiaEscalar());
      this.escalando.set(null);
      this.notificaciones.exito('Ticket escalado a Soporte');
      await this.cargar();
    } catch (e) {
      this.notificaciones.error(e, 'No se pudo escalar el ticket');
    } finally {
      this.guardando.set(false);
    }
  }

  protected async estadoGrupo(g: Grupo, estado: EstadoAtencion): Promise<void> {
    try {
      await this.operacion.cambiarEstadoAtenciones(g.tickets.map((t) => t.id), estado);
      await this.cargar();
    } catch (e) {
      this.notificaciones.error(e);
    }
  }

  protected async estadoTicket(t: Atencion, estado: EstadoAtencion): Promise<void> {
    try {
      await this.operacion.cambiarEstadoAtencion(t, estado);
      await this.cargar();
    } catch (e) {
      this.notificaciones.error(e);
    }
  }

  protected async eliminarGrupo(g: Grupo): Promise<void> {
    const varios = g.tickets.length > 1;
    if (!(await this.confirmacion.pedir({ titulo: varios ? `¿Eliminar estos ${g.tickets.length} tickets?` : '¿Eliminar este ticket?',
      mensaje: varios ? 'Se borra el registro con todas sus PCs.' : 'Se borra el ticket.',
      consecuencias: ['Dejará de contar en el desempeño de quien lo registró y de sus colaboradores.'],
      aceptar: varios ? 'Sí, eliminar los tickets' : 'Sí, eliminar el ticket' }))) return;
    try {
      await this.operacion.eliminarAtenciones(g.tickets.map((t) => t.id));
      this.notificaciones.exito('Eliminado.');
      await this.cargar();
    } catch (e) {
      this.notificaciones.error(e);
    }
  }

  /** Admin/encargado: da de baja la PC pedida o rechaza el pedido (con el porqué) */
  protected async resolverBaja(s: SolicitudBaja, aprobar: boolean): Promise<void> {
    let respuesta: string | null = null;
    if (aprobar) {
      if (!(await this.confirmacion.pedir({ titulo: '¿Dar de baja esta PC?', mensaje: `${s.pc?.etiqueta ?? 'La PC'} pasará a estado De baja.`,
        consecuencias: [`Motivo: ${s.motivo}`], aceptar: 'Sí, dar de baja' }))) return;
    } else {
      respuesta = prompt(`¿Por qué se rechaza la baja de ${s.pc?.etiqueta}?`)?.trim() || null;
      if (!respuesta) return;
    }
    try {
      await this.operacion.resolverBaja(s.id, aprobar, respuesta);
      this.notificaciones.exito(aprobar ? `${s.pc?.etiqueta} dada de baja.` : 'Solicitud rechazada.');
      await Promise.all([this.cargar(), this.catalogos.recargar('ambiente_pcs')]);
    } catch (e) {
      this.notificaciones.error(e);
    }
  }

  /** CSV of the loaded tickets (also triggered from the page header) */
  exportar(): void {
    const filas = this.filtrados().map((a) => {
      const d = this.det(a);
      const extra = [
        textoDe(PEDIDOS_DOCENTE, d.pedido), d.programas, this.programas(d.software_ids), textoDe(ACCIONES_PROGRAMA, d.accion),
        (d.checklist ?? []).map((c) => textoDe(CHECKLIST_PREVENTIVO, c)).join(' / '), d.diagnostico,
        textoDe(RESULTADOS_CORRECTIVO, d.resultado), d.persona, textoDe(TIPOS_PERSONA, d.tipo_persona), d.facultad,
      ].filter(Boolean).join(' · ');
      return [
        formatoFecha(a.creado_en, 'fechaHora'),
        TIPOS_TICKET[a.tipo]?.texto ?? a.tipo, a.ambiente?.codigo ?? '', a.pc?.etiqueta ?? '', this.solicitante(a),
        PRIORIDADES[a.prioridad].texto, ESTADOS[a.estado].texto,
        a.turno ? this.nombreTurno[a.turno] : '', a.medio_solicitud ?? '',
        a.descripcion, a.solucion ?? '', extra, a.autor?.nombre_completo ?? '',
        (a.colaboradores ?? []).map((id) => this.nombres().get(id) ?? '').join(', '),
        a.fuera_de_turno ? 'Sí' : '',
      ];
    });
    descargarCsv('tickets.csv', ['Fecha', 'Tipo', 'Laboratorio', 'PC', 'Docente / persona', 'Prioridad', 'Estado', 'Turno', 'Medio',
      'Motivo / falla',
      'Solución', 'Detalles', 'Registró', 'Colaboradores', 'Fuera de turno'], filas);
  }
}
