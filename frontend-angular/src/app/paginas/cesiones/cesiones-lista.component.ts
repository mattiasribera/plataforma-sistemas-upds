import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IconoComponent } from '../../compartido/icono.component';
import { EsqueletoComponent } from '../../compartido/esqueleto.component';
import { faseCarga } from '../../compartido/estado-carga';
import { EstadoErrorComponent } from '../../compartido/estado-error.component';
import { PanelesService } from '../../core/paneles.service';
import { AuthService } from '../../core/auth.service';
import { CatalogosService } from '../../core/catalogos.service';
import { DIAS_SEMANA, fechaCorta, hhmm, hoyIso } from '../../core/fechas';
import { Cesion } from '../../core/modelos';
import { NotificacionesService } from '../../core/notificaciones.service';
import { AsignacionesService } from '../../core/asignaciones.service';
import { ConfirmacionService } from '../../core/confirmacion.service';
import { CedidoPorReubicacion, FilaCedido, filasCedidos } from '../../core/cedidos';
import { OcupacionService } from '../../core/ocupacion.service';

/**
 * Lista de ambientes cedidos: quién se va, a quién deja el laboratorio, qué
 * días y a dónde va. Incluye las cesiones y las clases reubicadas (upstream
 * script 42: una reubicación se muestra igual que una cesión).
 */
@Component({
  selector: 'app-cesiones-lista',
  imports: [FormsModule, IconoComponent, EsqueletoComponent, EstadoErrorComponent],
  template: `
    <div class="mb-3 flex flex-wrap items-center gap-2">
      <select class="campo !w-auto" aria-label="Vigencia" [ngModel]="soloVigentes()" (ngModelChange)="soloVigentes.set($event); cargar()">
        <option [ngValue]="true">Vigentes (desde hoy)</option>
        <option [ngValue]="false">Todas</option>
      </select>
      <select class="campo !w-auto" [ngModel]="orden()" (ngModelChange)="orden.set($event)" aria-label="Ordenar">
        <option value="proxima">Fecha más próxima</option>
        <option value="lejana">Fecha más lejana</option>
        <option value="recientes">Registradas recientemente</option>
        <option value="docente">Docente que cede (A-Z)</option>
      </select>
      <select class="campo !w-auto" [ngModel]="tipo()" (ngModelChange)="tipo.set($event)" aria-label="Tipo">
        <option value="todos">Cesiones y reubicaciones</option>
        <option value="cesion">Solo cesiones</option>
        <option value="reubicacion">Solo reubicaciones</option>
      </select>
      <div class="relative min-w-52 flex-1">
        <app-icono nombre="buscar" [tamano]="16" class="absolute top-1/2 left-3 -translate-y-1/2 text-slate-400" />
        <input maxlength="60" class="campo !pl-9" placeholder="Docente, materia, motivo, aula…" [ngModel]="busqueda()" (ngModelChange)="busqueda.set($event)">
      </div>
      @if (auth.puedeEditar()) {
        <button class="btn-primario" (click)="paneles.abrirCesion({})"><app-icono nombre="ceder" [tamano]="16" /> Nueva cesión</button>
      }
    </div>

    @switch (fase()) {
      @case ('cargando') { <app-esqueleto forma="tabla" [cantidad]="6" etiqueta="Cargando ambientes cedidos…" /> }
      @case ('error') { <app-estado-error [mensaje]="error()" [ocupado]="cargando()" (reintentar)="cargar()" /> }
      @default {
    <div class="tarjeta overflow-x-auto">
      <table class="tabla">
        <thead>
          <tr><th>Se va</th><th>Horario</th><th>Viene</th><th>Días</th><th>Se va al aula</th><th></th></tr>
        </thead>
        <tbody>
          @for (f of filtradas(); track f.clave) {
            <tr>
              <td>
                <p class="font-medium">{{ f.seVa }}</p>
                <p class="text-xs text-slate-500">{{ f.seVaMateria }}</p>
              </td>
              <td class="whitespace-nowrap">
                {{ dias[f.dia] }} {{ hhmm(f.horaInicio) }}–{{ hhmm(f.horaFin) }}
                <span class="chip ml-1 bg-slate-100 font-semibold">{{ catalogos.codigoAmbiente(f.ambienteId) }}</span>
              </td>
              <td>
                <p class="font-medium">{{ f.viene || '—' }}</p>
                <p class="text-xs text-slate-500">{{ f.vieneMateria }}</p>
                <p class="text-xs text-slate-400 italic">{{ f.motivo }}</p>
              </td>
              <td>
                <div class="flex max-w-xs flex-wrap gap-1">
                  @for (d of f.fechas.slice(0, 6); track d) {
                    <span class="chip" [class]="d < hoy ? 'bg-slate-100 text-slate-400' : 'bg-cedida-fondo text-cedida-texto'">{{ fechaCorta(d) }}</span>
                  }
                  @if (f.fechas.length > 6) { <span class="chip bg-slate-100">+{{ f.fechas.length - 6 }}</span> }
                </div>
              </td>
              <td>
                @if (f.aula) { <span class="font-medium">{{ f.aula }}</span> }
                @else if (f.cesion) { <span class="text-sm text-slate-400">Sin indicar</span> }
                @else { <span class="text-sm text-critico-texto">Clase suspendida</span> }
              </td>
              <td class="text-right whitespace-nowrap">
                @if (auth.puedeEditar()) {
                  @if (f.cesion; as c) {
                    <button class="btn-fantasma btn-sm" (click)="paneles.abrirCesion({ id: c.id })" title="Editar" aria-label="Editar"><app-icono nombre="editar" [tamano]="16" /></button>
                    <button class="btn-fantasma btn-sm text-red-600" (click)="eliminar(c)" title="Eliminar" aria-label="Eliminar"><app-icono nombre="eliminar" [tamano]="16" /></button>
                  } @else if (f.asignacionId) {
                    <button class="btn-fantasma btn-sm" (click)="paneles.abrirAsignacion(f.asignacionId)" title="Editar la clase que se va (sus días reubicados)" aria-label="Editar la clase que se va (sus días reubicados)"><app-icono nombre="editar" [tamano]="16" /></button>
                  }
                }
              </td>
            </tr>
          } @empty {
            <tr><td colspan="6" class="py-10 text-center text-slate-500">{{ cargando() ? 'Cargando…' : 'No hay ambientes cedidos.' }}</td></tr>
          }
        </tbody>
      </table>
    </div>
      }
    }
  `,
})
export class CesionesListaComponent {
  private readonly confirmacion = inject(ConfirmacionService);
  protected readonly auth = inject(AuthService);
  protected readonly catalogos = inject(CatalogosService);
  protected readonly paneles = inject(PanelesService);
  private readonly datos = inject(AsignacionesService);
  private readonly notificaciones = inject(NotificacionesService);
  private readonly ocupacion = inject(OcupacionService);

  protected readonly hhmm = hhmm;
  protected readonly fechaCorta = fechaCorta;
  protected readonly dias = DIAS_SEMANA;
  protected readonly hoy = hoyIso();

  protected readonly cesiones = signal<Cesion[]>([]);
  protected readonly reubicaciones = signal<CedidoPorReubicacion[]>([]);
  protected readonly tipo = signal<'todos' | 'cesion' | 'reubicacion'>('todos');
  /** Cesiones and relocations in one shape */
  private readonly filas = computed<FilaCedido[]>(() => filasCedidos(this.cesiones(), this.reubicaciones()));
  protected readonly cargando = signal(false);
  /** Why the last load failed ('' when it worked) */
  protected readonly error = signal('');
  /** Loading -> error -> empty -> rows (estado-carga.ts) */
  protected readonly fase = computed(() => faseCarga({ cargando: this.cargando(), error: this.error(), vacio: !this.filas().length }));
  protected readonly soloVigentes = signal(true);
  protected readonly busqueda = signal('');
  protected readonly orden = signal<'proxima' | 'lejana' | 'recientes' | 'docente'>('proxima');

  protected readonly filtradas = computed(() => {
    const texto = this.busqueda().trim().toLowerCase();
    const lista = this.filas().filter((f) => {
      if (this.tipo() === 'cesion' && !f.cesion) return false;
      if (this.tipo() === 'reubicacion' && f.cesion) return false;
      if (this.soloVigentes() && !f.fechas.some((x) => x >= this.hoy)) return false;
      if (!texto) return true;
      return `${f.seVa} ${f.seVaMateria} ${f.viene} ${f.vieneMateria} ${f.motivo} ${f.aula ?? ''}`.toLowerCase().includes(texto);
    });
    // Primera fecha que interesa: la próxima (o la última si ya pasaron todas)
    const fechaClave = (f: FilaCedido) => f.fechas.find((x) => x >= this.hoy) ?? f.fechas.at(-1) ?? '';
    switch (this.orden()) {
      case 'proxima': return lista.sort((a, b) => fechaClave(a).localeCompare(fechaClave(b)));
      case 'lejana': return lista.sort((a, b) => fechaClave(b).localeCompare(fechaClave(a)));
      case 'docente': return lista.sort((a, b) => a.seVa.localeCompare(b.seVa, 'es'));
      default: return lista.sort((a, b) => b.id - a.id);
    }
  });

  constructor() {
    // Carga al iniciar y cuando se guarda algo en un panel
    effect(() => {
      this.paneles.cambios();
      untracked(() => void this.cargar());
    });
  }

  protected async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      // Relocations only from today when showing the current ones (the full list can be long)
      const [cesiones, reubicaciones] = await Promise.all([
        this.datos.listarCesiones(), this.ocupacion.cedidosPorReubicacion(this.soloVigentes() ? this.hoy : null),
      ]);
      this.cesiones.set(cesiones);
      this.reubicaciones.set(reubicaciones);
      this.error.set('');
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : String(e));
    } finally {
      this.cargando.set(false);
    }
  }

  protected async eliminar(c: Cesion): Promise<void> {
    if (!(await this.confirmacion.pedir({ titulo: '¿Eliminar esta cesión?', mensaje: 'Se borra la cesión.', consecuencias: ['El docente volverá a su laboratorio en esas fechas.'], aceptar: 'Sí, eliminar la cesión' }))) return;
    try {
      await this.datos.eliminarCesion(c.id);
    } catch (e) {
      this.notificaciones.error(e);
      return;
    }
    this.notificaciones.exito('Cesión eliminada.');
    this.paneles.notificarCambio();
  }
}
