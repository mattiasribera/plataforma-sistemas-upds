import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { SenalDirective } from '../../compartido/senal.directive';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { environment } from '../../../environments/environment';
import { EstadoChipComponent } from '../../compartido/estado-chip.component';
import { FechaPipe } from '../../compartido/fecha.pipe';
import { IconoComponent } from '../../compartido/icono.component';
import { ApiService } from '../../core/api.service';
import { PermisosService } from '../../core/permisos.service';
import { CatalogosService } from '../../core/catalogos.service';
import { fechaActual, horaActual } from '../../core/fechas';
import { Ambiente, EstadoVivoAmbiente, Ocupacion } from '../../core/modelos';
import { OcupacionService } from '../../core/ocupacion.service';
import { PanelesService } from '../../core/paneles.service';
import { TIPOS_TICKET } from '../../core/tickets';
import { AmbientesComponent } from '../catalogos/ambientes.component';
import { construirSalas, ESTADOS_SALA, lineaAhora, SalaAhora } from '../centro/salas-ahora';
import { EstadoLaboratorio, ORDEN_SEMAFORO, Semaforo } from './semaforo-laboratorio';

/**
 * Laboratorios (E2): short title with a one-line summary, semáforo filter chips with counts and a
 * search box, then one card per lab: code, name, semáforo pill (only red/yellow cards are tinted),
 * one line with what runs now or "Libre hasta las HH:MM" plus the operative PCs, the reasons
 * (only for red/yellow labs) and the last record; the per-PC detail lives in the side panel.
 * Data: lab list and PCs from the catalogues, semáforo/reasons/last record from
 * `GET /tablero-laboratorios`, class now and "libre hasta" from `GET /estado-ambientes` + today's
 * `GET /ocupaciones` (the Centro de control helpers in `centro/salas-ahora.ts`). A card opens the
 * lab's side panel (croquis, horario, clases, QR stickers); `?lab=<id>` opens it straight away.
 * Editors open the management table with the "Administrar laboratorios" button.
 */
@Component({
  selector: 'app-laboratorios',
  imports: [SenalDirective, EstadoChipComponent, FechaPipe, IconoComponent, AmbientesComponent, RouterLink],
  template: `
    <header class="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1">
      <h1 class="font-titulo text-[21px] font-bold text-texto sm:text-[23px]">Laboratorios</h1>
      <a class="btn-secundario btn-sm ml-auto min-h-10" routerLink="/software"><app-icono nombre="software" [tamano]="16" /> Software</a>
      <p class="flex w-full flex-wrap gap-x-3.5 gap-y-0.5 text-[13.5px] text-texto-2">
        <span><b class="font-mono font-semibold text-texto">{{ laboratorios().length }}</b> laboratorios</span>
        @if (resumenPcs(); as r) {
          <span><b class="font-mono font-semibold text-texto">{{ r.operativas }}</b><span class="font-mono">/{{ r.total }}</span> PCs operativas</span>
        }
      </p>
    </header>

    <!-- Semáforo chips (filter) + search -->
    <div class="mb-4 flex flex-wrap items-center gap-2.5">
      <label class="flex min-h-11 w-full items-center gap-2 rounded-full bg-superficie px-3.5 text-texto-3 ring-1 ring-borde-fuerte ring-inset focus-within:ring-2 focus-within:ring-foco sm:order-last sm:ml-auto sm:w-72">
        <app-icono nombre="buscar" [tamano]="16" />
        <span class="sr-only">Buscar laboratorio</span>
        <input type="search" class="min-w-0 flex-1 bg-transparent text-base text-texto outline-none placeholder:text-texto-3 sm:text-sm"
               placeholder="Buscar LAB-05, nombre…" [value]="busqueda()" (input)="buscar($event)">
      </label>
      @if (estados(); as e) {
        <div class="flex flex-wrap gap-2" role="group" aria-label="Filtrar por semáforo">
          <button type="button" class="inline-flex min-h-10 items-center gap-2 rounded-full px-3.5 text-[13.5px] font-semibold transition-colors"
                  [class]="claseFiltro(null)" [attr.aria-pressed]="filtro() === null" (click)="filtro.set(null)">
            Todos <span class="font-mono text-[12.5px] font-medium opacity-80">{{ laboratorios().length }}</span>
          </button>
          @for (s of ordenSemaforo; track s) {
            <button type="button" class="inline-flex min-h-10 items-center gap-2 rounded-full px-3.5 text-[13.5px] font-semibold transition-colors"
                    [class]="claseFiltro(s)" [attr.aria-pressed]="filtro() === s" [title]="titulos[s]" (click)="filtrar(s)">
              <span class="h-2 w-2 rounded-full" [class]="estadosSala[s].punto" aria-hidden="true"></span>
              {{ estadosSala[s].texto }} <span class="font-mono text-[12.5px] font-medium opacity-80">{{ resumen()[s] }}</span>
            </button>
          }
        </div>
      } @else if (cargandoEstados()) {
        <span class="text-sm text-texto-3" role="status">Cargando semáforo…</span>
      } @else {
        <span class="text-sm text-texto-2">No se pudo cargar el semáforo.</span>
        <button type="button" class="btn-secundario btn-sm" (click)="cargarEstados()">Reintentar</button>
      }
    </div>

    <div class="grid gap-4 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
      @for (a of visibles(); track a.id) {
        @let s = sala(a.id);
        @let e = estadoDe(a.id);
        <button type="button" class="flex flex-col gap-3 rounded-tarjeta border p-4 text-left shadow-sombra-1 transition hover:-translate-y-0.5 hover:shadow-sombra-2"
                [appSenal]="s?.semaforo" senalModo="empeora" [senalClase]="s?.semaforo === 'rojo' ? 'destello-critico' : 'destello-atencion'"
                [class]="claseTarjeta(s)" [attr.aria-label]="etiqueta(a, s)" (click)="abrir(a)">
          <span class="flex items-start gap-2.5">
            <span class="min-w-0 flex-1">
              <span class="block font-mono text-base font-semibold text-texto">{{ a.codigo }}</span>
              @if (a.nombre) { <span class="block truncate text-[13.5px] text-texto-2">{{ a.nombre }}</span> }
            </span>
            @if (a.estado !== 'activo') { <app-estado-chip [estado]="a.estado" /> }
            @if (s) {
              <span class="inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12.5px] font-semibold" [class]="clasePill(s.semaforo)">
                <span class="h-1.5 w-1.5 rounded-full" [class]="estadosSala[s.semaforo].punto" aria-hidden="true"></span>{{ estadosSala[s.semaforo].texto }}
              </span>
            }
          </span>

          @if (s?.ahora || totalPcs(a.id)) {
            <span class="flex items-baseline justify-between gap-3 text-[13.5px] text-texto-2">
              <span class="min-w-0 truncate">
                @if (s?.ahora; as ahora) {
                  @if (ahora.ocupado) {
                    <b class="font-semibold text-texto">{{ ahora.titulo }}</b> · hasta <span class="font-mono">{{ ahora.hasta }}</span>
                  } @else {
                    <b class="font-semibold text-texto">{{ linea(ahora) }}</b>
                  }
                }
              </span>
              @if (totalPcs(a.id)) {
                <span class="shrink-0 font-mono"><b class="font-semibold text-texto">{{ pcsOperativas(a.id) }}</b>/{{ totalPcs(a.id) }} PCs</span>
              }
            </span>
          }

          @if (e && e.semaforo !== 'verde' && s?.motivos?.length) {
            <span class="grid gap-1 text-[13.5px] text-texto-2">
              @for (m of s!.motivos; track m) {
                <span class="flex items-start gap-2">
                  <app-icono nombre="alerta" [tamano]="16" class="mt-0.5 shrink-0" [class]="estadosSala[e.semaforo].texto_tono" />
                  <span class="min-w-0">{{ m }}</span>
                </span>
              }
            </span>
          }

          <span class="mt-auto flex flex-wrap justify-between gap-x-3 gap-y-1 border-t border-borde pt-2.5 text-[12.5px] text-texto-3">
            <span>{{ a.ubicacion || a.capacidad + ' puestos' }}</span>
            @if (e?.ultima; as u) {
              <span class="truncate">{{ tipoTexto(u.tipo) }} · <span class="font-mono">{{ u.creado_en | fecha: 'cortaHora' }}</span></span>
            } @else if (e) {
              <span>Sin registros</span>
            }
          </span>
        </button>
      } @empty {
        <div class="col-span-full grid justify-items-center gap-2 rounded-tarjeta bg-superficie px-5 py-12 text-center" role="status">
          <app-icono nombre="laboratorio" [tamano]="32" class="text-texto-3" />
          <h2 class="font-titulo text-[19px] font-bold text-texto">{{ laboratorios().length ? 'Ningún laboratorio coincide' : 'No hay laboratorios cargados' }}</h2>
          @if (laboratorios().length) {
            <p class="max-w-[46ch] text-sm text-texto-2">Prueba con el código, por ejemplo <span class="font-mono">LAB-05</span>, o con parte del nombre.</p>
            <button type="button" class="btn-secundario mt-1 min-h-11" (click)="limpiar()">Quitar filtros</button>
          }
        </div>
      }
    </div>

    @if (permisos.puedeEditar('laboratorios')) {
      @if (mostrarAdmin()) {
        <section class="mt-8 border-t border-borde pt-6">
          <app-ambientes />
          <button type="button" class="btn-secundario btn-sm mt-4" (click)="mostrarAdmin.set(false)">Ocultar administración</button>
        </section>
      } @else {
        <button type="button" class="btn-secundario btn-sm mt-6" (click)="mostrarAdmin.set(true)">Administrar laboratorios</button>
      }
    }
  `,
})
export class LaboratoriosComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly ocupacion = inject(OcupacionService);
  protected readonly permisos = inject(PermisosService);
  protected readonly catalogos = inject(CatalogosService);
  private readonly paneles = inject(PanelesService);
  private readonly ruta = inject(ActivatedRoute);

  private readonly hoy = fechaActual(environment.zonaHoraria);

  protected readonly laboratorios = computed(() => this.catalogos.laboratorios());

  protected readonly estadosSala = ESTADOS_SALA;
  protected readonly ordenSemaforo = ORDEN_SEMAFORO;
  protected readonly linea = lineaAhora;
  protected readonly titulos: Record<Semaforo, string> = {
    rojo: 'Objetos perdidos en custodia',
    amarillo: 'PCs atendidas en los últimos 7 días, en mantenimiento, de baja o con solicitud de baja',
    verde: 'Sin novedades',
  };

  /** Semáforo per lab (null until loaded or after an error) */
  protected readonly estados = signal<Map<number, EstadoLaboratorio> | null>(null);
  private readonly tablero = signal<EstadoLaboratorio[] | null>(null);
  private readonly vivos = signal<EstadoVivoAmbiente[] | null>(null);
  private readonly ocupacionesHoy = signal<Ocupacion[] | null>(null);
  private readonly hora = signal(horaActual(environment.zonaHoraria));
  protected readonly cargandoEstados = signal(false);
  /** Colour picked in the chips (null = every lab) */
  protected readonly filtro = signal<Semaforo | null>(null);
  protected readonly busqueda = signal('');
  /** Editors' management table, hidden until asked for */
  protected readonly mostrarAdmin = signal(false);

  /** Centro de control tiles (semáforo + what runs now) by lab id */
  private readonly salas = computed(() => {
    const t = this.tablero();
    return new Map((t ? construirSalas(t, this.vivos(), this.ocupacionesHoy(), this.hora()) : []).map((s) => [s.id, s]));
  });

  protected readonly resumen = computed(() => {
    const cuenta: Record<Semaforo, number> = { rojo: 0, amarillo: 0, verde: 0 };
    for (const e of this.estados()?.values() ?? []) cuenta[e.semaforo]++;
    return cuenta;
  });

  /** PCs of every lab, from the tablero (null until it loads) */
  protected readonly resumenPcs = computed(() => {
    const t = this.tablero();
    if (!t) return null;
    return t.reduce((r, l) => ({
      total: r.total + l.total_pcs, operativas: r.operativas + l.pcs_operativas,
      mantenimiento: r.mantenimiento + l.pcs_mantenimiento, baja: r.baja + l.pcs_baja,
    }), { total: 0, operativas: 0, mantenimiento: 0, baja: 0 });
  });

  protected readonly visibles = computed(() => {
    const filtro = this.filtro();
    const q = this.busqueda().trim().toLowerCase();
    return this.laboratorios().filter((a) =>
      (!filtro || this.estadoDe(a.id)?.semaforo === filtro)
      && (!q || `${a.codigo} ${a.nombre ?? ''} ${a.ubicacion ?? ''}`.toLowerCase().includes(q)));
  });

  ngOnInit(): void {
    void this.cargarEstados();
    // `?lab=<id>` (from the Centro de control) opens that lab's panel straight away
    const lab = Number(this.ruta.snapshot.queryParamMap.get('lab'));
    if (Number.isInteger(lab) && lab > 0) this.paneles.abrirLaboratorio(lab, this.hoy, 'croquis');
  }

  protected async cargarEstados(): Promise<void> {
    this.cargandoEstados.set(true);
    this.hora.set(horaActual(environment.zonaHoraria));
    const [tablero, vivos, ocupaciones] = await Promise.allSettled([
      this.api.get<EstadoLaboratorio[]>('/tablero-laboratorios'),
      this.ocupacion.estadoAmbientes(),
      this.ocupacion.ocupaciones(this.hoy, this.hoy),
    ]);
    // The directory still works without the tablero; the chips row offers a retry
    this.tablero.set(tablero.status === 'fulfilled' ? tablero.value : null);
    this.estados.set(tablero.status === 'fulfilled' ? new Map(tablero.value.map((e) => [e.ambiente_id, e])) : null);
    // Without occupancy the card claims nothing about classes
    this.vivos.set(vivos.status === 'fulfilled' ? vivos.value : null);
    this.ocupacionesHoy.set(ocupaciones.status === 'fulfilled' ? ocupaciones.value : null);
    this.cargandoEstados.set(false);
  }

  protected estadoDe(id: number): EstadoLaboratorio | undefined {
    return this.estados()?.get(id);
  }

  protected sala(id: number): SalaAhora | undefined {
    return this.salas().get(id);
  }

  protected filtrar(s: Semaforo): void {
    this.filtro.update((f) => (f === s ? null : s));
  }

  protected buscar(e: Event): void {
    this.busqueda.set((e.target as HTMLInputElement).value);
  }

  protected limpiar(): void {
    this.filtro.set(null);
    this.busqueda.set('');
  }

  protected claseFiltro(s: Semaforo | null): string {
    return this.filtro() === s
      ? 'bg-acento text-white shadow-sombra-1'
      : 'bg-superficie text-texto-2 ring-1 ring-borde ring-inset hover:text-texto hover:ring-borde-fuerte';
  }

  /** Only labs that need attention are tinted */
  protected claseTarjeta(s: SalaAhora | undefined): string {
    if (s?.semaforo === 'rojo') return 'border-critico-punto/35 bg-critico-fondo/45';
    if (s?.semaforo === 'amarillo') return 'border-atencion-punto/35 bg-atencion-fondo/45';
    return 'border-transparent bg-superficie';
  }

  protected clasePill(s: Semaforo): string {
    return { rojo: 'bg-critico-fondo text-critico-texto', amarillo: 'bg-atencion-fondo text-atencion-texto', verde: 'bg-ok-fondo text-ok-texto' }[s];
  }

  protected totalPcs(id: number): number {
    return this.catalogos.pcsPorAmbiente().get(id)?.length ?? 0;
  }

  protected pcsOperativas(id: number): number {
    return (this.catalogos.pcsPorAmbiente().get(id) ?? []).filter((pc) => pc.estado === 'operativa').length;
  }

  protected tipoTexto(tipo: string): string {
    return TIPOS_TICKET[tipo as keyof typeof TIPOS_TICKET]?.corto ?? tipo;
  }

  /** Accessible name of a card: code, name, state, what runs now, PCs */
  protected etiqueta(a: Ambiente, s: SalaAhora | undefined): string {
    const partes = [`${a.codigo}${a.nombre ? ', ' + a.nombre : ''}`];
    if (s) partes.push(`Estado: ${ESTADOS_SALA[s.semaforo].texto}`);
    if (s?.ahora) partes.push(s.ahora.ocupado ? `En clase: ${s.ahora.titulo}, hasta las ${s.ahora.hasta}` : lineaAhora(s.ahora));
    if (this.totalPcs(a.id)) partes.push(`${this.pcsOperativas(a.id)} de ${this.totalPcs(a.id)} PCs operativas`);
    partes.push('Abrir croquis, horario y clases');
    return partes.join('. ');
  }

  protected abrir(a: Ambiente): void {
    this.paneles.abrirLaboratorio(a.id, this.hoy, 'croquis');
  }
}
