import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import { FiltroBarra, ValorFiltro } from '../../compartido/barra-filtros';
import { BarraFiltrosComponent } from '../../compartido/barra-filtros.component';
import { PageHeaderComponent } from '../../compartido/page-header.component';
import {
  ACCIONES_AUDITORIA, AuditoriaService, CambioAuditoria, ENTIDADES_AUDITORIA, FiltroAuditoria,
} from '../../core/auditoria.service';
import { AuditoriaCatalogosComponent } from './auditoria-catalogos.component';
import { AuditoriaTablaComponent } from './auditoria-tabla.component';

type Seccion = 'soporte' | 'catalogos';
const SECCIONES: readonly { clave: Seccion; texto: string }[] = [
  { clave: 'soporte', texto: 'Soporte' },
  { clave: 'catalogos', texto: 'Catálogos' },
];

/**
 * Auditoría de cambios (solo lectura): qué se creó, editó o borró. La ven el
 * Jefe y quien tiene dashboard; el backend es quien decide (403 al resto).
 * Dos secciones: Soporte (registro de la API) y Catálogos (docentes, materias,
 * laboratorios, PCs... desde el trigger de horarios).
 */
@Component({
  selector: 'app-auditoria',
  imports: [BarraFiltrosComponent, PageHeaderComponent, AuditoriaTablaComponent, AuditoriaCatalogosComponent],
  template: `
    <app-page-header titulo="Auditoría"
                     descripcion="Rastro de cambios: qué se creó, qué se editó y qué se borró, y quién lo hizo. Visible solo para Jefes." />

    <!-- Secciones: Soporte (AuditoriaCambios) y Catálogos de horarios (trigger 0041), en la URL como ?seccion= -->
    <nav class="mb-3 flex gap-1.5 overflow-x-auto" aria-label="Secciones de la auditoría">
      @for (s of secciones; track s.clave) {
        <button type="button" class="toque flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm font-medium transition"
                [class]="seccion() === s.clave ? 'border-acento bg-acento text-white' : 'border-borde-fuerte bg-superficie text-texto-2 hover:border-acento'"
                [attr.aria-current]="seccion() === s.clave ? 'page' : null" (click)="irA(s.clave)">
          {{ s.texto }}
        </button>
      }
    </nav>

    @if (seccion() === 'catalogos') {
      <app-auditoria-catalogos />
    } @else {
    <app-barra-filtros etiqueta="Filtros de la auditoría" [conBusqueda]="false" [filtros]="filtrosBarra()"
                       (elegir)="elegirFiltro($event.clave, $event.valor)" (limpiar)="limpiar()">
      <span class="text-xs text-texto-3" aria-live="polite">{{ filas().length }} registro{{ filas().length === 1 ? '' : 's' }}</span>
    </app-barra-filtros>

    @if (cargando()) {
      <p class="text-sm text-texto-3">Cargando…</p>
    } @else if (error()) {
      <div class="tarjeta border-critico-punto/40 bg-critico-fondo p-4 text-sm text-critico-texto">
        No se pudo cargar la auditoría: {{ error() }}
        <button class="btn-secundario btn-sm ml-2" (click)="cargar()">Reintentar</button>
      </div>
    } @else {
      <app-auditoria-tabla [filas]="filas()" />
    }
    }
  `,
})
export class AuditoriaComponent implements OnInit {
  private readonly auditoria = inject(AuditoriaService);
  private readonly router = inject(Router);

  /** Open section from the URL (?seccion=catalogos); anything else = soporte */
  readonly seccionUrl = input<string | undefined>(undefined, { alias: 'seccion' });
  protected readonly secciones = SECCIONES;
  protected readonly seccion = computed<Seccion>(() => (this.seccionUrl() === 'catalogos' ? 'catalogos' : 'soporte'));

  protected readonly entidades = ENTIDADES_AUDITORIA;
  protected readonly acciones = ACCIONES_AUDITORIA;
  protected readonly filtro = signal<FiltroAuditoria>({ entidad: '', accion: '' });
  protected readonly filas = signal<CambioAuditoria[]>([]);
  protected readonly filtrosBarra = computed<FiltroBarra[]>(() => [
    { clave: 'entidad', etiqueta: 'Entidad', valor: this.filtro().entidad, todos: '', textoTodos: 'Todas',
      opciones: this.entidades.map((e) => ({ valor: e, texto: e })) },
    { clave: 'accion', etiqueta: 'Acción', valor: this.filtro().accion, todos: '', textoTodos: 'Todas',
      opciones: this.acciones.map((a) => ({ valor: a, texto: a })) },
  ]);
  protected readonly cargando = signal(true);
  protected readonly error = signal('');

  ngOnInit(): void {
    void this.cargar();
  }

  protected irA(seccion: Seccion): void {
    void this.router.navigate([], {
      queryParams: { seccion: seccion === 'soporte' ? null : seccion },
      queryParamsHandling: 'merge',
    });
  }

  /** Like the Django select (`onchange=submit`): every change reloads */
  /** A popover filter of the bar ("all" comes back as '' / null) */
  protected elegirFiltro(clave: string, valor: ValorFiltro): void {
    this.filtrar({ [clave]: valor === null ? '' : String(valor) } as Partial<FiltroAuditoria>);
  }

  protected filtrar(cambio: Partial<FiltroAuditoria>): void {
    this.filtro.update((f) => ({ ...f, ...cambio }));
    void this.cargar();
  }

  protected limpiar(): void {
    this.filtro.set({ entidad: '', accion: '' });
    void this.cargar();
  }

  protected async cargar(): Promise<void> {
    this.cargando.set(true);
    this.error.set('');
    try {
      this.filas.set(await this.auditoria.listar(this.filtro()));
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : String(e));
    } finally {
      this.cargando.set(false);
    }
  }
}
