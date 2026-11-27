import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { BuscadorComponent, OpcionBuscador } from '../../compartido/buscador.component';
import { EstadoVacioComponent } from '../../compartido/estado-vacio.component';
import { FechaPipe } from '../../compartido/fecha.pipe';
import { IconoComponent } from '../../compartido/icono.component';
import { ModalComponent } from '../../compartido/modal.component';
import { CatalogosService } from '../../core/catalogos.service';
import { NotificacionesService } from '../../core/notificaciones.service';
import {
  cuerpoPrestamo, errorPrestamo, FormPrestamo, haceCuanto, ITEMS_PRESTAMO, Prestamo, quienTiene, textoItem,
} from '../../core/prestamos';
import { PrestamosService } from '../../core/prestamos.service';

/** The relative times move every 30 s */
const TIC_MS = 30_000;
/** Last lab used for a loan, per browser (a convenience; the form works without it) */
const CLAVE_LAB = 'upds.prestamos.lab';

function labGuardado(): number | null {
  try {
    const v = Number(localStorage.getItem(CLAVE_LAB));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

function guardarLab(id: number): void {
  try {
    localStorage.setItem(CLAVE_LAB, String(id));
  } catch {
    /* storage unavailable: nothing to remember */
  }
}

/**
 * "Préstamos" of Mi turno: the open loans of every lab (so the next shift sees them), a quick
 * "Prestar" form (open it, fill lab, item, docente or a free name, send: two interactions) and a
 * one-tap "Devuelto". Data: `prestamos_abiertos` of `GET /mi-turno`; writes go to `/prestamos`
 * and `cambiado` asks the page to reload. "Historial" lists past loans (open or all, per lab).
 */
@Component({
  selector: 'app-prestamos-turno',
  imports: [FormsModule, BuscadorComponent, EstadoVacioComponent, FechaPipe, IconoComponent, ModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <section class="rounded-tarjeta bg-superficie p-4 shadow-sombra-1 sm:p-5" aria-labelledby="prestamos-titulo">
      <div class="mb-2 flex items-center gap-3">
        <h2 id="prestamos-titulo" class="font-titulo text-[17px] font-bold text-texto">Préstamos</h2>
        <span class="text-[13px] text-texto-3"><span class="font-mono">{{ prestamos().length }}</span> sin devolver</span>
        <button type="button" class="btn-fantasma btn-sm ml-auto min-h-10" (click)="abrirHistorial()">
          <app-icono nombre="historial" [tamano]="15" /> Historial
        </button>
        @if (puedeEditar() && !abierto()) {
          <button type="button" class="btn-secundario btn-sm min-h-10" (click)="abrir()">
            <app-icono nombre="agregar" [tamano]="15" /> Prestar
          </button>
        }
      </div>

      @if (abierto()) {
        <form class="mb-3 grid gap-3 rounded-control bg-superficie-2 p-3" (ngSubmit)="prestar()" aria-label="Nuevo préstamo">
          <fieldset>
            <legend class="etiqueta">Laboratorio</legend>
            <div class="flex flex-wrap gap-1.5">
              @for (l of labs(); track l.id) {
                <button type="button" class="min-h-9 rounded-full border px-3 text-[13px] font-medium transition"
                        [class]="form().ambiente_id === l.id ? 'border-acento bg-acento-suave text-acento-texto' : 'border-borde text-texto-2 hover:bg-superficie-3'"
                        [attr.aria-pressed]="form().ambiente_id === l.id" (click)="cambiar({ ambiente_id: l.id })">{{ l.codigo }}</button>
              }
            </div>
          </fieldset>
          <fieldset>
            <legend class="etiqueta">¿Qué prestas?</legend>
            <div class="flex flex-wrap gap-1.5">
              @for (i of items; track i.valor) {
                <button type="button" class="min-h-9 rounded-full border px-3 text-[13px] font-medium transition"
                        [class]="form().item === i.valor ? 'border-acento bg-acento-suave text-acento-texto' : 'border-borde text-texto-2 hover:bg-superficie-3'"
                        [attr.aria-pressed]="form().item === i.valor" (click)="cambiar({ item: i.valor })">{{ i.texto }}</button>
              }
            </div>
          </fieldset>
          @if (form().item === 'otro') {
            <label class="grid gap-1">
              <span class="etiqueta !mb-0">Describe qué prestas</span>
              <input class="campo" maxlength="200" name="detalle" [ngModel]="form().detalle" (ngModelChange)="cambiar({ detalle: $event })" placeholder="Ej: puntero láser">
            </label>
          }
          <div class="grid gap-1">
            <span class="etiqueta !mb-0">¿Quién se lo lleva?</span>
            @if (form().docente_id === null && form().solicitante) {
              <p class="flex items-center gap-2 text-sm text-texto">
                <span class="chip bg-superficie-3 text-texto-2">{{ form().solicitante }}</span>
                <button type="button" class="btn-fantasma btn-sm" (click)="cambiar({ solicitante: '' })">Cambiar</button>
              </p>
            } @else {
              <app-buscador [opciones]="opcionesDocentes()" [valor]="form().docente_id" (valorChange)="cambiar({ docente_id: $event, solicitante: '' })"
                            placeholder="Busca al docente o escribe un nombre" [permitirCrear]="true" etiquetaCrear="Usar"
                            (crear)="cambiar({ docente_id: null, solicitante: $event })" />
            }
          </div>
          @if (error()) { <p class="text-sm text-critico-texto" role="alert">{{ error() }}</p> }
          <div class="flex flex-wrap justify-end gap-2">
            <button type="button" class="btn-fantasma min-h-10" (click)="cerrar()">Cancelar</button>
            <button type="submit" class="btn-primario min-h-10" [disabled]="guardando()">
              <app-icono nombre="entregar" [tamano]="16" /> Registrar préstamo
            </button>
          </div>
        </form>
      }

      @if (prestamos().length) {
        <ul class="-mx-2 grid gap-0.5">
          @for (p of prestamos(); track p.id) {
            <li class="grid min-h-12 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-control px-2 py-2">
              <span class="grid h-[34px] w-[34px] place-items-center rounded-[10px] bg-atencion-fondo text-atencion-texto"><app-icono nombre="entregar" [tamano]="17" /></span>
              <span class="min-w-0">
                <b class="block truncate text-[14px] font-semibold text-texto">{{ texto(p) }} · {{ p.ambiente.codigo }}</b>
                <small class="block truncate text-[12.5px] text-texto-3">{{ quien(p) }} · <time [attr.datetime]="p.prestado_en">{{ hace(p) }}</time></small>
              </span>
              @if (puedeEditar()) {
                <button type="button" class="btn-secundario btn-sm min-h-10" [disabled]="devolviendo() === p.id" (click)="devolver(p)"
                        [attr.aria-label]="'Marcar devuelto: ' + texto(p) + ' de ' + quien(p)">
                  <app-icono nombre="check" [tamano]="15" /> Devuelto
                </button>
              }
            </li>
          }
        </ul>
      } @else {
        <p class="flex items-center gap-2 py-2 text-sm text-texto-2"><app-icono nombre="ok" [tamano]="18" class="text-ok-texto" /> No hay préstamos sin devolver.</p>
      }
    </section>

    <app-modal [abierto]="historial()" titulo="Historial de préstamos" ancho="lg" (cerrar)="historial.set(false)">
      <div class="mb-3 flex flex-wrap items-center gap-2">
        <div class="flex rounded-lg bg-superficie-3 p-0.5" role="group" aria-label="Préstamos">
          <button type="button" class="toque rounded-md px-3 py-1 text-sm font-medium transition" [attr.aria-pressed]="soloAbiertos()"
                  [class]="soloAbiertos() ? 'bg-superficie text-acento-texto shadow-sombra-1' : 'text-texto-2'" (click)="filtrarHistorial(true, labHistorial())">Sin devolver</button>
          <button type="button" class="toque rounded-md px-3 py-1 text-sm font-medium transition" [attr.aria-pressed]="!soloAbiertos()"
                  [class]="!soloAbiertos() ? 'bg-superficie text-acento-texto shadow-sombra-1' : 'text-texto-2'" (click)="filtrarHistorial(false, labHistorial())">Todos</button>
        </div>
        <label class="sr-only" for="prestamos-historial-lab">Laboratorio</label>
        <select id="prestamos-historial-lab" class="campo h-9 w-auto" [ngModel]="labHistorial()" (ngModelChange)="filtrarHistorial(soloAbiertos(), $event)">
          <option [ngValue]="null">Todos los laboratorios</option>
          @for (l of labs(); track l.id) { <option [ngValue]="l.id">{{ l.codigo }}</option> }
        </select>
      </div>
      @if (errorHistorial()) {
        <p class="mb-3 text-sm text-critico-texto" role="alert">No se cargó el historial: {{ errorHistorial() }}</p>
      }
      <ul class="space-y-2" [attr.aria-busy]="cargandoHistorial()">
        @for (p of pasados(); track p.id) {
          <li class="tarjeta p-3 text-sm">
            <div class="flex flex-wrap items-baseline justify-between gap-2">
              <b class="font-semibold text-texto">{{ texto(p) }} · {{ p.ambiente.codigo }}</b>
              <span class="text-xs" [class]="p.estado === 'prestado' ? 'font-medium text-atencion-texto' : 'text-texto-3'">
                {{ p.estado === 'prestado' ? 'Sin devolver' : 'Devuelto' }}
              </span>
            </div>
            <p class="mt-0.5 text-texto-2">{{ quien(p) }}</p>
            <p class="mt-0.5 text-xs text-texto-3">
              Prestado {{ p.prestado_en | fecha: 'fechaHora' }}@if (p.entrego) { por {{ p.entrego.nombre_completo }} }
              @if (p.devuelto_en) { · devuelto {{ p.devuelto_en | fecha: 'fechaHora' }}@if (p.recibio) { · recibió {{ p.recibio.nombre_completo }} } }
            </p>
          </li>
        } @empty {
          @if (!cargandoHistorial() && !errorHistorial()) {
            <app-estado-vacio titulo="Sin préstamos con estos filtros" />
          }
        }
      </ul>
      @if (pasados().length >= limiteHistorial) {
        <p class="mt-2 text-xs text-texto-3">Se muestran los {{ limiteHistorial }} más recientes.</p>
      }
      <ng-container pie><button class="btn-secundario" (click)="historial.set(false)">Cerrar</button></ng-container>
    </app-modal>
  `,
})
export class PrestamosTurnoComponent {
  private readonly servicio = inject(PrestamosService);
  private readonly catalogos = inject(CatalogosService);
  private readonly notificaciones = inject(NotificacionesService);

  readonly prestamos = input.required<readonly Prestamo[]>();
  readonly labs = input.required<readonly { id: number; codigo: string }[]>();
  readonly puedeEditar = input(false);
  /** A loan was created or returned: the page reloads */
  readonly cambiado = output<void>();

  protected readonly items = ITEMS_PRESTAMO;
  protected readonly abierto = signal(false);
  protected readonly guardando = signal(false);
  protected readonly devolviendo = signal<number | null>(null);
  protected readonly error = signal('');
  protected readonly form = signal<FormPrestamo>({ ambiente_id: null, item: 'hdmi', docente_id: null, solicitante: '', detalle: '' });
  private readonly ahora = signal(new Date());
  protected readonly historial = signal(false);
  protected readonly soloAbiertos = signal(false);
  protected readonly labHistorial = signal<number | null>(null);
  protected readonly pasados = signal<Prestamo[]>([]);
  protected readonly cargandoHistorial = signal(false);
  protected readonly errorHistorial = signal('');
  /** The API returns at most this many loans */
  protected readonly limiteHistorial = 500;
  private pedidoHistorial = 0;

  protected readonly opcionesDocentes = computed<OpcionBuscador[]>(() =>
    this.catalogos.docentesActivos().map((d) => ({ id: d.id, texto: `${d.nombres} ${d.apellidos}` })));

  constructor() {
    const tic = setInterval(() => this.ahora.set(new Date()), TIC_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(tic));
  }

  protected texto(p: Prestamo): string {
    return textoItem(p.item, p.detalle);
  }

  protected quien(p: Prestamo): string {
    return quienTiene(p);
  }

  protected hace(p: Prestamo): string {
    return haceCuanto(p.prestado_en, this.ahora());
  }

  protected abrir(): void {
    this.form.set(this.vacio());
    this.error.set('');
    this.abierto.set(true);
  }

  protected cerrar(): void {
    this.abierto.set(false);
    this.error.set('');
  }

  protected cambiar(cambio: Partial<FormPrestamo>): void {
    this.form.update((f) => ({ ...f, ...cambio }));
    this.error.set('');
  }

  protected async prestar(): Promise<void> {
    const f = this.form();
    const problema = errorPrestamo(f);
    if (problema || f.ambiente_id === null) {
      this.error.set(problema ?? 'Elige el laboratorio.');
      return;
    }
    this.guardando.set(true);
    try {
      await this.servicio.prestar(cuerpoPrestamo({ ...f, ambiente_id: f.ambiente_id }));
      guardarLab(f.ambiente_id);
      this.notificaciones.exito('Préstamo registrado.');
      this.abierto.set(false);
      this.cambiado.emit();
    } catch (e) {
      this.notificaciones.error(e, 'No se registró el préstamo');
    } finally {
      this.guardando.set(false);
    }
  }

  protected async devolver(p: Prestamo): Promise<void> {
    this.devolviendo.set(p.id);
    try {
      await this.servicio.devolver(p.id);
      this.notificaciones.exito(`${textoItem(p.item, p.detalle)} devuelto.`);
      this.cambiado.emit();
    } catch (e) {
      this.notificaciones.error(e, 'No se marcó como devuelto');
      this.cambiado.emit();
    } finally {
      this.devolviendo.set(null);
    }
  }

  protected abrirHistorial(): void {
    this.historial.set(true);
    this.filtrarHistorial(this.soloAbiertos(), this.labHistorial());
  }

  protected filtrarHistorial(abiertos: boolean, ambienteId: number | null): void {
    this.soloAbiertos.set(abiertos);
    this.labHistorial.set(ambienteId);
    void this.cargarHistorial();
  }

  private async cargarHistorial(): Promise<void> {
    const pedido = ++this.pedidoHistorial;
    this.cargandoHistorial.set(true);
    this.pasados.set([]);
    try {
      const lista = await this.servicio.listar({ abiertos: this.soloAbiertos(), ambienteId: this.labHistorial() });
      if (pedido !== this.pedidoHistorial) return;
      this.pasados.set(lista);
      this.errorHistorial.set('');
    } catch (e) {
      if (pedido === this.pedidoHistorial) this.errorHistorial.set(e instanceof Error ? e.message : String(e));
    } finally {
      if (pedido === this.pedidoHistorial) this.cargandoHistorial.set(false);
    }
  }

  /** Fresh form: the last lab used (if it is still listed), else the only lab */
  private vacio(): FormPrestamo {
    const labs = this.labs();
    const guardado = labGuardado();
    const lab = labs.find((l) => l.id === guardado)?.id ?? (labs.length === 1 ? labs[0].id : null);
    return { ambiente_id: lab, item: 'hdmi', docente_id: null, solicitante: '', detalle: '' };
  }
}
