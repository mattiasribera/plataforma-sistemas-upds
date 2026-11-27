import { Component, computed, effect, inject, OnInit, signal, untracked } from '@angular/core';
import { EstadoVacioComponent } from '../../compartido/estado-vacio.component';
import { senalDiferida } from '../../compartido/filtros.component';
import { ChipFiltro, FiltroBarra, ValorFiltro } from '../../compartido/barra-filtros';
import { BarraFiltrosComponent } from '../../compartido/barra-filtros.component';
import { fechaActual } from '../../core/fechas';
import { environment } from '../../../environments/environment';
import { FiltroFechasComponent } from '../../compartido/filtro-fechas.component';
import { chipsRango } from '../../compartido/rango-fechas';
import { PaginadorComponent } from '../../compartido/paginador.component';
import {
  ActorAuditoria, AuditoriaCatalogosService, CambioCatalogo, FILTRO_CATALOGOS_VACIO, FiltroAuditoriaCatalogos, TABLAS_AUDITADAS,
} from '../../core/auditoria-catalogos.service';
import { AuditoriaCatalogosTablaComponent } from './auditoria-catalogos-tabla.component';

/**
 * "Catálogos" tab of the audit page: who created, edited or deleted docentes,
 * materias, labs, PCs, feriados, software... (DB trigger, migration 0041).
 * Server-side filters and pagination; every filter change goes back to page 1.
 */
@Component({
  selector: 'app-auditoria-catalogos',
  imports: [FiltroFechasComponent, EstadoVacioComponent, BarraFiltrosComponent, PaginadorComponent, AuditoriaCatalogosTablaComponent],
  template: `
    <app-barra-filtros etiqueta="Filtros de la auditoría de catálogos" placeholder="Número de registro (#)" etiquetaBusqueda="Registro (#)"
                       [(busqueda)]="registro" [filtros]="filtrosBarra()" [chipsExtra]="chipsFechas()"
                       (elegir)="elegirFiltro($event.clave, $event.valor)" (quitar)="quitarFecha($event)" (limpiar)="limpiar()">
      <app-filtro-fechas [desde]="filtro().desde" [hasta]="filtro().hasta" (cambiar)="filtrar({ desde: $event.desde, hasta: $event.hasta })" />
    </app-barra-filtros>

    @if (cargando() && !pagina()) {
      <p class="text-sm text-slate-600">Cargando…</p>
    } @else if (error()) {
      <div class="tarjeta border-red-300 bg-red-50 p-4 text-sm text-red-800">
        No se pudo cargar la auditoría de catálogos: {{ error() }}
        <button class="btn-secundario btn-sm ml-2" type="button" (click)="cargar()">Reintentar</button>
      </div>
    } @else if (pagina(); as p) {
      @if (p.filas.length) {
        <app-auditoria-catalogos-tabla [filas]="p.filas" />
        <app-paginador [total]="p.total" [pagina]="numeroPagina()" (paginaChange)="irAPagina($event)"
                       [porPagina]="porPagina()" (porPaginaChange)="cambiarPorPagina($event)" nombre="cambio(s)" />
      } @else if (activos()) {
        <app-estado-vacio class="tarjeta" variante="sin-resultados" titulo="No hay cambios con estos filtros"
                          descripcion="Prueba con otro catálogo, persona o rango de fechas." accion="Limpiar filtros" (accionar)="limpiar()" />
      } @else {
        <app-estado-vacio class="tarjeta" titulo="Sin cambios en los catálogos todavía"
                          descripcion="Cada alta, edición o baja de docentes, materias, laboratorios, PCs, feriados o software aparecerá acá con quién la hizo." />
      }
    }
  `,
})
export class AuditoriaCatalogosComponent implements OnInit {
  private readonly servicio = inject(AuditoriaCatalogosService);

  protected readonly tablas = Object.entries(TABLAS_AUDITADAS);
  protected readonly filtro = signal<FiltroAuditoriaCatalogos>(FILTRO_CATALOGOS_VACIO);
  /** Typed record id; applied after a pause (senalDiferida) */
  protected readonly registro = signal('');
  private readonly registroDiferido = senalDiferida(this.registro);
  protected readonly actores = signal<ActorAuditoria[]>([]);
  protected readonly pagina = signal<{ total: number; filas: CambioCatalogo[] } | null>(null);
  protected readonly numeroPagina = signal(1);
  protected readonly porPagina = signal(50);
  protected readonly cargando = signal(true);
  protected readonly error = signal('');

  protected readonly filtrosBarra = computed<FiltroBarra[]>(() => [
    { clave: 'tabla', etiqueta: 'Catálogo', valor: this.filtro().tabla, todos: '',
      opciones: this.tablas.map(([valor, texto]) => ({ valor, texto })) },
    { clave: 'actor', etiqueta: 'Quién', valor: this.filtro().actor, todos: '',
      opciones: this.actores().map((a) => ({ valor: String(a.id), texto: a.nombre || 'Sin nombre' })) },
  ]);
  protected readonly chipsFechas = computed<ChipFiltro[]>(() =>
    chipsRango({ desde: this.filtro().desde, hasta: this.filtro().hasta }, fechaActual(environment.zonaHoraria)));

  protected readonly activos = computed(() => {
    const f = this.filtro();
    return [f.tabla, f.actor, f.registro.trim(), f.desde, f.hasta].filter(Boolean).length;
  });

  /** Ignores answers of a request that a newer filter change already replaced */
  private pedido = 0;

  constructor() {
    effect(() => {
      const registro = this.registroDiferido();
      untracked(() => {
        if (registro !== this.filtro().registro) this.filtrar({ registro });
      });
    });
  }

  ngOnInit(): void {
    void this.cargar();
    this.servicio.actores().then((a) => this.actores.set(a), () => this.actores.set([]));
  }

  protected quitarFecha(clave: string): void {
    if (clave === 'fecha') this.filtrar({ desde: null, hasta: null });
  }

  /** A popover filter of the bar ("all" comes back as '' / null) */
  protected elegirFiltro(clave: string, valor: ValorFiltro): void {
    this.filtrar({ [clave]: valor === null ? '' : String(valor) } as Partial<FiltroAuditoriaCatalogos>);
  }

  protected filtrar(cambio: Partial<FiltroAuditoriaCatalogos>): void {
    this.filtro.update((f) => ({ ...f, ...cambio }));
    this.numeroPagina.set(1);
    void this.cargar();
  }

  protected limpiar(): void {
    this.registro.set('');
    this.filtro.set(FILTRO_CATALOGOS_VACIO);
    this.numeroPagina.set(1);
    void this.cargar();
  }

  protected irAPagina(n: number): void {
    if (n === this.numeroPagina()) return;
    this.numeroPagina.set(n);
    void this.cargar();
  }

  protected cambiarPorPagina(n: number): void {
    this.porPagina.set(n);
    this.numeroPagina.set(1);
    void this.cargar();
  }

  protected async cargar(): Promise<void> {
    const pedido = ++this.pedido;
    this.cargando.set(true);
    this.error.set('');
    try {
      const respuesta = await this.servicio.listar(this.filtro(), this.numeroPagina(), this.porPagina());
      if (pedido === this.pedido) this.pagina.set(respuesta);
    } catch (e) {
      if (pedido === this.pedido) this.error.set(e instanceof Error ? e.message : String(e));
    } finally {
      if (pedido === this.pedido) this.cargando.set(false);
    }
  }
}
