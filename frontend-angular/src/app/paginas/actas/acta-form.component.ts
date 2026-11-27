import { Component, computed, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { BuscadorComponent, OpcionBuscador } from '../../compartido/buscador.component';
import { IconoComponent } from '../../compartido/icono.component';
import type { ActasService, EstadoDestino, OpcionActivoActa, TipoActa } from '../../core/actas.service';
import type { InsumosService, OpcionInsumo } from '../../core/insumos.service';
import type { JerarquiaService } from '../../core/jerarquia.service';
import { cantidadConUnidad } from '../inventario/insumos';
import { NOMBRE_TIPO_ACTIVO, opcionesArea } from '../inventario/inventario';
import {
  avisoStock, BorradorActa, buscarOpciones, cambiarTipo, descripcionActivo, ESTADOS_DESTINO, LineaActivo, LineaInsumo, motivoNoDisponible,
  textosActa, TIPOS_ACTA,
} from './actas';

const MAX_RESULTADOS = 8;

/**
 * Draft form of an acta (presentational): tipo (only when it is created: entrega or devolución),
 * área (Soporte jerarquía), the person (who receives, or who returns in a devolución), ubicación
 * destino, observaciones and the lines. A devolución carries assets only, each with its estado
 * destino (En depósito / Baja). Assets are searched by código, serie, marca or modelo;
 * the ones de baja or already in another open borrador show why they cannot be added. Insumos show
 * their stock and warn when the amount is above it (the API refuses the emission then).
 */
@Component({
  selector: 'app-acta-form',
  imports: [FormsModule, BuscadorComponent, IconoComponent],
  template: `
    @let b = borrador();
    @let t = textos();
    <form id="form-acta" class="space-y-4" (ngSubmit)="guardar.emit()">
      @if (tipoEditable()) {
        <fieldset>
          <legend class="etiqueta">Tipo de acta</legend>
          <div class="flex flex-wrap gap-2" role="radiogroup" aria-label="Tipo de acta">
            @for (o of tipos; track o.valor) {
              <button type="button" role="radio" class="min-h-11 flex-1 rounded-lg border px-3 text-sm font-semibold transition-colors sm:flex-none"
                      [class]="b.tipo === o.valor ? 'border-acento bg-acento-suave text-acento-texto' : 'border-borde bg-superficie text-texto-2 hover:bg-superficie-2'"
                      [attr.aria-checked]="b.tipo === o.valor" (click)="elegirTipo(o.valor)">{{ o.texto }}</button>
            }
          </div>
          @if (b.tipo === 'devolucion') {
            <p class="mt-1.5 text-xs text-texto-3">Un funcionario devuelve equipos: van al área de destino (depósito) o se dan de baja, y quedan sin responsable.</p>
          }
        </fieldset>
      }
      <div>
        <span class="etiqueta" id="acta-area">{{ b.tipo === 'devolucion' ? 'Área de destino (p. ej., depósito) *' : 'Área que recibe *' }}</span>
        <app-buscador role="group" aria-labelledby="acta-area" [opciones]="areas()" [(valor)]="b.area_id" placeholder="Busca el área por nombre" />
      </div>
      <div class="grid gap-3 sm:grid-cols-2">
        <div class="sm:col-span-2">
          <label class="etiqueta" for="acta-receptor">Nombre de {{ t.persona.toLowerCase() }} *</label>
          <input id="acta-receptor" class="campo" maxlength="120" required [(ngModel)]="b.receptor_nombre" name="receptor" autocomplete="off">
        </div>
        <div>
          <label class="etiqueta" for="acta-ci">CI</label>
          <input id="acta-ci" class="campo" maxlength="20" [(ngModel)]="b.receptor_ci" name="ci" autocomplete="off" placeholder="Ej: 4455667 LP">
        </div>
        <div>
          <label class="etiqueta" for="acta-cargo">Cargo</label>
          <input id="acta-cargo" class="campo" maxlength="120" [(ngModel)]="b.receptor_cargo" name="cargo" placeholder="Ej: Contadora">
        </div>
      </div>
      <div>
        <label class="etiqueta" for="acta-ubicacion">Ubicación destino</label>
        <input id="acta-ubicacion" class="campo" maxlength="120" [(ngModel)]="b.ubicacion_destino" name="ubicacion"
               [placeholder]="b.tipo === 'devolucion' ? 'Ej: Depósito, estante 3 (solo para los que van a depósito)' : 'Ej: Bloque B, oficina 204 (se aplica a los activos al emitir)'">
      </div>

      <fieldset class="min-w-0 space-y-2">
        <legend class="etiqueta">Activos ({{ b.activos.length }})</legend>
        @for (a of b.activos; track a.id) {
          <div class="flex flex-wrap items-center gap-2 rounded-lg border border-borde bg-superficie-2 px-3 py-2">
            <app-icono nombre="inventario" [tamano]="16" class="text-texto-3" />
            <span class="min-w-0 flex-1">
              <span class="block font-mono text-sm font-semibold text-texto">{{ a.codigo }}</span>
              <span class="block truncate text-xs text-texto-3">{{ tipo(a.tipo) }}{{ a.descripcion ? ' · ' + a.descripcion : '' }}</span>
            </span>
            @if (b.tipo === 'devolucion') {
              <label class="sr-only" [for]="'acta-destino-' + a.id">Estado destino de {{ a.codigo }}</label>
              <select class="campo !w-auto !py-1.5 text-sm" [id]="'acta-destino-' + a.id" [name]="'destino' + a.id"
                      [ngModel]="a.estado_destino" (ngModelChange)="elegirDestino(a, $event)">
                @for (d of destinos; track d.valor) { <option [ngValue]="d.valor">{{ d.texto }}</option> }
              </select>
            }
            <button type="button" class="btn-icono" [attr.aria-label]="'Quitar ' + a.codigo" (click)="quitarActivo(a.id)">
              <app-icono nombre="cerrar" [tamano]="16" />
            </button>
          </div>
        }
        <label class="sr-only" for="acta-buscar-activo">Buscar activo</label>
        <input id="acta-buscar-activo" type="search" class="campo" maxlength="100" placeholder="Agregar activo: busca por código o serie"
               [ngModel]="textoActivo()" (ngModelChange)="textoActivo.set($event)" name="buscarActivo" autocomplete="off">
        @if (textoActivo().trim()) {
          <ul class="divide-y divide-borde rounded-lg border border-borde" aria-label="Activos encontrados">
            @for (o of resultadosActivos(); track o.id) {
              @let motivo = motivoDe(o);
              <li class="flex items-center gap-2 px-3 py-2">
                <span class="min-w-0 flex-1">
                  <span class="block font-mono text-sm font-semibold text-texto">{{ o.codigo_activo }}</span>
                  <span class="block truncate text-xs text-texto-3">{{ tipo(o.tipo) }} · {{ o.area_nombre }}{{ descripcion(o) ? ' · ' + descripcion(o) : '' }}</span>
                  @if (motivo) { <span class="block text-xs font-medium text-atencion-texto">{{ motivo }}</span> }
                </span>
                <button type="button" class="btn-secundario btn-sm" [disabled]="!!motivo" (click)="agregarActivo(o)"
                        [attr.aria-label]="'Agregar ' + o.codigo_activo">Agregar</button>
              </li>
            } @empty {
              <li class="px-3 py-2 text-sm text-texto-3">Ningún activo coincide.</li>
            }
          </ul>
        }
      </fieldset>

      @if (b.tipo !== 'devolucion') {
      <fieldset class="min-w-0 space-y-2">
        <legend class="etiqueta">Insumos ({{ b.insumos.length }})</legend>
        @for (l of b.insumos; track l.id) {
          <div class="rounded-lg border border-borde bg-superficie-2 px-3 py-2">
            <div class="flex flex-wrap items-center gap-2">
              <span class="min-w-0 flex-1">
                <span class="block text-sm font-semibold text-texto">{{ l.nombre }}</span>
                <span class="block text-xs text-texto-3"><span class="font-mono">{{ l.codigo }}</span> · Stock: {{ conUnidad(l.stock, l) }}</span>
              </span>
              <label class="sr-only" [for]="'acta-cant-' + l.id">Cantidad de {{ l.codigo }}</label>
              <input [id]="'acta-cant-' + l.id" type="number" class="campo w-24" min="1" step="1" inputmode="numeric"
                     [(ngModel)]="l.cantidad" [name]="'cantidad' + l.id">
              <button type="button" class="btn-icono" [attr.aria-label]="'Quitar ' + l.codigo" (click)="quitarInsumo(l.id)">
                <app-icono nombre="cerrar" [tamano]="16" />
              </button>
            </div>
            @if (aviso(l); as texto) {
              <p class="mt-1 text-xs font-medium text-atencion-texto" role="status">{{ texto }}</p>
            }
          </div>
        }
        <label class="sr-only" for="acta-buscar-insumo">Buscar insumo</label>
        <input id="acta-buscar-insumo" type="search" class="campo" maxlength="100" placeholder="Agregar insumo: busca por código o nombre"
               [ngModel]="textoInsumo()" (ngModelChange)="textoInsumo.set($event)" name="buscarInsumo" autocomplete="off">
        @if (textoInsumo().trim()) {
          <ul class="divide-y divide-borde rounded-lg border border-borde" aria-label="Insumos encontrados">
            @for (o of resultadosInsumos(); track o.id) {
              <li class="flex items-center gap-2 px-3 py-2">
                <span class="min-w-0 flex-1">
                  <span class="block text-sm font-semibold text-texto">{{ o.nombre }}</span>
                  <span class="block text-xs text-texto-3"><span class="font-mono">{{ o.codigo }}</span> · quedan {{ cantidad(o.stock, o.unidad) }}</span>
                </span>
                <button type="button" class="btn-secundario btn-sm" (click)="agregarInsumo(o)" [attr.aria-label]="'Agregar ' + o.codigo">Agregar</button>
              </li>
            } @empty {
              <li class="px-3 py-2 text-sm text-texto-3">Ningún insumo coincide.</li>
            }
          </ul>
        }
      </fieldset>
      }

      <div>
        <label class="etiqueta" for="acta-obs">Observaciones</label>
        <textarea id="acta-obs" class="campo" rows="3" maxlength="1000" [(ngModel)]="b.observaciones" name="observaciones"
                  [placeholder]="b.tipo === 'devolucion' ? 'Estado del equipo, accesorios devueltos, motivo del retiro…' : 'Estado del equipo, accesorios entregados…'"></textarea>
      </div>
    </form>
  `,
})
export class ActaFormComponent {
  readonly borrador = input.required<BorradorActa>();
  /** Id of the borrador being edited (its own assets stay available) */
  readonly actaId = input<number | null>(null);
  /** Only a new acta chooses its tipo; a saved borrador keeps it */
  readonly tipoEditable = input(false);
  readonly areas = input<OpcionBuscador[]>([]);
  readonly opcionesActivos = input<OpcionActivoActa[]>([]);
  readonly opcionesInsumos = input<OpcionInsumo[]>([]);
  readonly guardar = output<void>();

  protected readonly tipos = TIPOS_ACTA;
  protected readonly destinos = ESTADOS_DESTINO;
  protected readonly textoActivo = signal('');
  protected readonly textoInsumo = signal('');
  /** Bumped on every add/remove so the result lists drop what is already in the form */
  private readonly cambios = signal(0);

  protected readonly resultadosActivos = computed(() => {
    this.cambios();
    const usados = new Set(this.borrador().activos.map((a) => a.id));
    return buscarOpciones(
      this.opcionesActivos().filter((o) => !usados.has(o.id)), this.textoActivo(),
      (o) => [o.codigo_activo, o.numero_serie, o.marca, o.modelo], MAX_RESULTADOS,
    );
  });

  protected readonly resultadosInsumos = computed(() => {
    this.cambios();
    const usados = new Set(this.borrador().insumos.map((i) => i.id));
    return buscarOpciones(
      this.opcionesInsumos().filter((o) => !usados.has(o.id)), this.textoInsumo(), (o) => [o.codigo, o.nombre], MAX_RESULTADOS,
    );
  });

  protected readonly textos = computed(() => {
    this.cambios();
    return textosActa(this.borrador().tipo);
  });

  protected elegirTipo(tipo: TipoActa): void {
    const b = this.borrador();
    if (b.tipo === tipo) return;
    Object.assign(b, cambiarTipo(b, tipo));
    this.textoInsumo.set('');
    this.cambios.update((n) => n + 1);
  }

  protected elegirDestino(a: LineaActivo, destino: EstadoDestino): void {
    a.estado_destino = destino;
    this.cambios.update((n) => n + 1);
  }

  protected tipo(t: string | null): string {
    return t ? NOMBRE_TIPO_ACTIVO[t as keyof typeof NOMBRE_TIPO_ACTIVO] ?? t : '';
  }

  protected descripcion(o: OpcionActivoActa): string {
    return descripcionActivo(o);
  }

  protected motivoDe(o: OpcionActivoActa): string | null {
    return motivoNoDisponible(o, this.actaId());
  }

  protected aviso(l: LineaInsumo): string | null {
    return avisoStock(l);
  }

  protected cantidad(n: number, unidad: OpcionInsumo['unidad']): string {
    return cantidadConUnidad(n, unidad);
  }

  protected conUnidad(n: number, l: LineaInsumo): string {
    return cantidadConUnidad(n, l.unidad);
  }

  protected agregarActivo(o: OpcionActivoActa): void {
    if (this.motivoDe(o)) return;
    const devolucion = this.borrador().tipo === 'devolucion';
    this.borrador().activos.push({
      id: o.id, codigo: o.codigo_activo, tipo: o.tipo, descripcion: descripcionActivo(o), estado_destino: devolucion ? 'en_deposito' : null,
    });
    this.textoActivo.set('');
    this.cambios.update((n) => n + 1);
  }

  protected quitarActivo(id: number): void {
    const b = this.borrador();
    b.activos = b.activos.filter((a) => a.id !== id);
    this.cambios.update((n) => n + 1);
  }

  protected agregarInsumo(o: OpcionInsumo): void {
    this.borrador().insumos.push({ id: o.id, codigo: o.codigo, nombre: o.nombre, unidad: o.unidad, stock: o.stock, cantidad: 1 });
    this.textoInsumo.set('');
    this.cambios.update((n) => n + 1);
  }

  protected quitarInsumo(id: number): void {
    const b = this.borrador();
    b.insumos = b.insumos.filter((i) => i.id !== id);
    this.cambios.update((n) => n + 1);
  }
}

/** What the form needs: active áreas and the asset / insumo pickers (loaded on every open) */
export interface DatosFormActa {
  areas: OpcionBuscador[];
  activos: OpcionActivoActa[];
  insumos: OpcionInsumo[];
}

export async function cargarDatosFormActa(
  jerarquia: JerarquiaService, actas: ActasService, insumos: InsumosService,
): Promise<DatosFormActa> {
  const [arbol, activos, opcionesInsumo] = await Promise.all([jerarquia.arbol(), actas.opcionesActivos(), insumos.opciones('', 500)]);
  return { areas: opcionesArea(arbol), activos, insumos: opcionesInsumo };
}
