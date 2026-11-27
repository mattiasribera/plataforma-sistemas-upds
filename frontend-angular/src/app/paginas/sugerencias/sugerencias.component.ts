import { Component, computed, inject, OnInit, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NotificacionesService } from '../../core/notificaciones.service';
import { PermisosService } from '../../core/permisos.service';
import { FiltroSugerencias, filtrarSugerencias, Sugerencia, SugerenciasService } from '../../core/sugerencias.service';
import { SugerenciaFormComponent } from './sugerencia-form.component';
import { CambioEstadoSugerencia, SugerenciasListaComponent } from './sugerencias-lista.component';

/**
 * Buzón de sugerencias (Django `sugerencias`), in both menu panels: every
 * logged-in role proposes ideas. The API lists only the caller's own unless they
 * reach `sugerencias` editar (Jefe, dashboard), who see all and close them
 * (revisada / descartada).
 */
@Component({
  selector: 'app-sugerencias',
  imports: [FormsModule, SugerenciaFormComponent, SugerenciasListaComponent],
  template: `
    <header class="mb-4">
      <h1 class="text-2xl font-bold">Buzón de sugerencias</h1>
      <p class="text-sm text-texto-2">{{ descripcion() }}</p>
    </header>

    <div class="mb-6 max-w-2xl">
      <app-sugerencia-form [enviando]="enviando()" (enviar)="enviar($event)" />
    </div>

    <div class="mb-3 flex max-w-2xl flex-wrap items-end justify-between gap-2">
      <h2 class="titulo-grupo !mx-0 !mb-0 border-b-0">Últimas sugerencias @if (!cargando() && !error()) { <span class="cuenta">{{ visibles().length }}</span> }</h2>
      <label class="flex items-center gap-2 text-sm">
        <span class="text-texto-2">Estado</span>
        <select class="campo !w-40 !py-1" name="filtro-estado" [ngModel]="filtro()" (ngModelChange)="filtro.set($event)">
          @for (f of filtros; track f.valor) { <option [value]="f.valor">{{ f.texto }}</option> }
        </select>
      </label>
    </div>
    @if (cargando()) {
      <p class="text-sm text-slate-500">Cargando…</p>
    } @else if (error()) {
      <div class="tarjeta border-red-300 bg-red-50 p-4 text-sm text-red-800">
        No se pudieron cargar las sugerencias: {{ error() }}
        <button class="btn-secundario btn-sm ml-2" (click)="cargar()">Reintentar</button>
      </div>
    } @else {
      <div class="max-w-2xl"><app-sugerencias-lista [sugerencias]="visibles()" [puedeGestionar]="puedeGestionar()" [ocupada]="ocupada()"
                                                  [vacio]="vacio()"
                                                  (cambiarEstado)="cambiarEstado($event)" /></div>
    }
  `,
})
export class SugerenciasComponent implements OnInit {
  private readonly servicio = inject(SugerenciasService);
  private readonly notificaciones = inject(NotificacionesService);
  private readonly permisos = inject(PermisosService);
  private readonly formulario = viewChild.required(SugerenciaFormComponent);

  protected readonly sugerencias = signal<Sugerencia[]>([]);
  protected readonly cargando = signal(true);
  protected readonly error = signal('');
  protected readonly enviando = signal(false);
  /** Closing a suggestion needs sugerencias editar (same check as the API) */
  protected readonly puedeGestionar = computed(() => this.permisos.puedeEditar('sugerencias'));
  protected readonly filtro = signal<FiltroSugerencias>('todas');
  protected readonly visibles = computed(() => filtrarSugerencias(this.sugerencias(), this.filtro()));
  /** Who reads them: managers see the whole team's, everyone else only their own (API rule) */
  protected readonly descripcion = computed(() =>
    this.puedeGestionar()
      ? 'Las ideas del equipo para mejorar el sistema. Ves las de todo el equipo.'
      : 'Tus ideas para mejorar el sistema. Solo ves las tuyas; las jefaturas ven todas.',
  );
  protected readonly vacio = computed(() => {
    if (this.filtro() !== 'todas') return 'No hay sugerencias en este estado';
    return this.puedeGestionar() ? 'Todavía no hay sugerencias' : 'Todavía no enviaste sugerencias';
  });
  /** Suggestion whose state is being saved */
  protected readonly ocupada = signal<number | null>(null);
  protected readonly filtros: { valor: FiltroSugerencias; texto: string }[] = [
    { valor: 'todas', texto: 'Todas' },
    { valor: 'pendiente', texto: 'Pendientes' },
    { valor: 'revisada', texto: 'Revisadas' },
    { valor: 'descartada', texto: 'Descartadas' },
  ];

  ngOnInit(): void {
    void this.cargar();
  }

  protected async cargar(): Promise<void> {
    this.cargando.set(true);
    this.error.set('');
    try {
      this.sugerencias.set(await this.servicio.listar());
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : String(e));
    } finally {
      this.cargando.set(false);
    }
  }

  protected async enviar(texto: string): Promise<void> {
    this.enviando.set(true);
    try {
      await this.servicio.enviar(texto);
      this.formulario().limpiar();
      this.notificaciones.exito('Sugerencia enviada.');
      await this.cargar();
    } catch (e) {
      this.notificaciones.error(e, 'No se pudo enviar la sugerencia');
    } finally {
      this.enviando.set(false);
    }
  }

  protected async cambiarEstado({ id, estado }: CambioEstadoSugerencia): Promise<void> {
    this.ocupada.set(id);
    try {
      const actualizada = await this.servicio.cambiarEstado(id, estado);
      this.sugerencias.update((lista) => lista.map((s) => (s.id === id ? actualizada : s)));
      this.notificaciones.exito(estado === 'revisada' ? 'Sugerencia marcada como revisada.' : 'Sugerencia descartada.');
    } catch (e) {
      this.notificaciones.error(e, 'No se cambió el estado de la sugerencia');
    } finally {
      this.ocupada.set(null);
    }
  }
}
