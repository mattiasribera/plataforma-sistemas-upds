import { esNoEncontrado } from '../../core/errores';
import { Component, computed, effect, ElementRef, inject, input, OnInit, signal, untracked, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { BotonGuardarDirective } from '../../compartido/boton-guardar.directive';
import { OpcionBuscador } from '../../compartido/buscador.component';
import { CodigoQrComponent } from '../../compartido/codigo-qr.component';
import { EstadoChipComponent } from '../../compartido/estado-chip.component';
import { EstadoErrorComponent } from '../../compartido/estado-error.component';
import { EstadoVacioComponent } from '../../compartido/estado-vacio.component';
import { FechaPipe } from '../../compartido/fecha.pipe';
import { confirmarGuardado } from '../../compartido/guardado';
import { IconoComponent } from '../../compartido/icono.component';
import { ModalComponent } from '../../compartido/modal.component';
import { Miga, PageHeaderComponent } from '../../compartido/page-header.component';
import { accionesFichaActivo, consultaNuevaAtencion } from '../../core/acciones-ficha';
import { Activo, EventoActivo, InventarioService } from '../../core/inventario.service';
import { JerarquiaService } from '../../core/jerarquia.service';
import { NotificacionesService } from '../../core/notificaciones.service';
import { PermisosService } from '../../core/permisos.service';
import { prefiereMenosMovimiento } from '../../core/transiciones';
import { ActivoFormComponent } from './activo-form.component';
import { ActivoLineaComponent } from './activo-linea.component';
import { PlanesResumenComponent } from '../mantenimiento/planes-resumen.component';
import {
  BorradorActivo, borradorDe, cambiosActivo, datosActivo, ESTILOS_ESTADO_ACTIVO, NOMBRE_TIPO_ACTIVO, opcionesArea, urlFicha,
  validarBorrador,
} from './inventario';

const POR_PAGINA = 30;

/**
 * Ficha of an office asset (`/inventario/activos/:id`, container): its data, a QR label that
 * opens this page (printable on its own) and the timeline. With `editar`: edit from here. Big
 * quick actions on top for the phone (QR): "Registrar atención de Soporte" (soporte_atenciones
 * editar) opens Nueva atención with this asset and its área, and "Ver línea de tiempo / IP".
 */
@Component({
  selector: 'app-activo-ficha',
  imports: [PageHeaderComponent, EstadoChipComponent, EstadoErrorComponent, EstadoVacioComponent, FechaPipe, IconoComponent, CodigoQrComponent, ModalComponent,
    BotonGuardarDirective, ActivoFormComponent, ActivoLineaComponent, PlanesResumenComponent],
  template: `
    <app-page-header [titulo]="activo()?.codigo_activo ?? 'Ficha de activo'" [migas]="migas()" [descripcion]="descripcion()"
                     [accion]="activo() && puedeEditar() ? 'Editar' : ''" accionIcono="editar" (accionar)="editar()">
      @if (activo()) {
        <button acciones type="button" class="btn-secundario min-h-11" (click)="imprimir()">
          <app-icono nombre="imprimir" [tamano]="16" /> Imprimir etiqueta
        </button>
      }
    </app-page-header>

    @if (activo(); as a) {
      <nav class="mb-4 grid gap-2 sm:flex sm:flex-wrap" aria-label="Acciones rápidas del activo">
        @for (c of acciones(); track c) {
          @if (c === 'soporte') {
            <button type="button" class="btn-primario min-h-12 w-full justify-center text-base sm:w-auto" (click)="registrarSoporte(a)"
                    [attr.aria-label]="'Registrar atención de Soporte para ' + a.codigo_activo">
              <app-icono nombre="soporte" [tamano]="20" /> Registrar atención de Soporte
            </button>
          } @else {
            <button type="button" class="btn-secundario min-h-12 w-full justify-center text-base sm:w-auto" (click)="verLinea()">
              <app-icono nombre="historial" [tamano]="20" /> Ver línea de tiempo / IP
            </button>
          }
        }
      </nav>
      <div #lineaIp tabindex="-1" class="scroll-mt-4 rounded-tarjeta focus:outline-none" aria-label="Datos, red y línea de tiempo del activo">
      <div class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <section class="tarjeta p-4" aria-labelledby="af-datos">
          <div class="mb-3 flex flex-wrap items-center gap-2">
            <h2 id="af-datos" class="text-sm font-semibold uppercase tracking-wide text-texto-3">Datos</h2>
            <app-estado-chip [estado]="a.estado" [mapa]="estilos" />
          </div>
          <dl class="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
            <div><dt class="text-texto-3">Tipo</dt><dd class="text-texto">{{ nombreTipo[a.tipo] }}</dd></div>
            <div><dt class="text-texto-3">Marca y modelo</dt><dd class="text-texto">{{ marcaModelo(a) || '—' }}</dd></div>
            <div class="sm:col-span-2"><dt class="text-texto-3">Área</dt>
              <dd class="text-texto">{{ rutaArea(a) }}</dd></div>
            <div><dt class="text-texto-3">Responsable</dt><dd class="text-texto">{{ a.responsable ?? '—' }}</dd></div>
            <div><dt class="text-texto-3">Ubicación</dt><dd class="text-texto">{{ a.ubicacion ?? '—' }}</dd></div>
            <div><dt class="text-texto-3">Número de serie</dt><dd class="font-mono text-texto">{{ a.numero_serie ?? '—' }}</dd></div>
            <div><dt class="text-texto-3">Compra y garantía</dt>
              <dd class="text-texto">
                @if (a.fecha_compra) { {{ a.fecha_compra | fecha }} } @else { — }
                · garantía
                @if (a.garantia_hasta) { hasta {{ a.garantia_hasta | fecha }} } @else { sin dato }
              </dd></div>
            <div><dt class="text-texto-3">IP</dt><dd class="font-mono text-texto">{{ a.ip ?? '—' }}</dd></div>
            <div><dt class="text-texto-3">MAC</dt><dd class="font-mono text-texto">{{ a.mac ?? '—' }}</dd></div>
            @if (a.notas) { <div class="sm:col-span-2"><dt class="text-texto-3">Notas</dt><dd class="whitespace-pre-line text-texto">{{ a.notas }}</dd></div> }
          </dl>
        </section>

        <section class="tarjeta zona-impresion flex flex-col items-center gap-2 p-4 text-center" aria-label="Etiqueta QR">
          <app-codigo-qr [texto]="urlQr()" tamano="9rem" [etiqueta]="'Ficha de ' + a.codigo_activo" />
          <p class="font-mono text-base font-bold text-texto">{{ a.codigo_activo }}</p>
          <p class="text-xs text-texto-2">{{ nombreTipo[a.tipo] }} · {{ a.area_nombre }}</p>
          <p class="text-[11px] text-texto-3">Escanea para ver su ficha</p>
        </section>
      </div>

      <!-- Preventive maintenance plans of this asset (B5); a registro reloads the timeline -->
      <app-planes-resumen objetivo="activo" [destinoId]="a.id" [puedeEditar]="puedeEditar()" (registrado)="recargarLinea()" />

      <div class="mt-6">
        <app-activo-linea [items]="eventos()" [total]="totalEventos()" [pagina]="pagina()" [porPagina]="porPagina"
                          [cargando]="cargandoLinea()" (paginaChange)="pagina.set($event)" />
      </div>
      </div>
    } @else if (noEncontrado()) {
      <app-estado-vacio class="tarjeta" titulo="No encontramos este activo"
                        descripcion="Puede que se haya eliminado. Vuelve al inventario para buscarlo." />
    } @else if (error()) {
      <app-estado-error titulo="No se pudo cargar la ficha del activo" [mensaje]="error()" [ocupado]="cargando()" (reintentar)="cargar()" />
    } @else {
      <p class="p-8 text-center text-sm text-texto-3">Cargando…</p>
    }

    <app-modal [abierto]="!!borrador()" titulo="Editar activo" ancho="lg" (cerrar)="borrador.set(null)">
      @if (borrador(); as b) {
        <app-activo-form [borrador]="b" [areas]="areas()" (guardar)="guardar()" />
      }
      <ng-container pie>
        <button class="btn-secundario" (click)="borrador.set(null)">Cancelar</button>
        <button class="btn-primario" type="submit" form="form-activo" [disabled]="guardando()" [appBotonGuardar]="guardando()" [guardado]="guardado()">Guardar</button>
      </ng-container>
    </app-modal>
  `,
})
export class ActivoFichaComponent implements OnInit {
  private readonly servicio = inject(InventarioService);
  private readonly jerarquia = inject(JerarquiaService);
  private readonly permisos = inject(PermisosService);
  private readonly notificaciones = inject(NotificacionesService);
  private readonly router = inject(Router);

  /** Route param (withComponentInputBinding) */
  readonly id = input<string>('');

  protected readonly nombreTipo = NOMBRE_TIPO_ACTIVO;
  protected readonly estilos = ESTILOS_ESTADO_ACTIVO;
  protected readonly porPagina = POR_PAGINA;
  protected readonly puedeEditar = computed(() => this.permisos.puedeEditar('inventario'));
  protected readonly acciones = computed(() => accionesFichaActivo(this.permisos.puedeEditar('soporte_atenciones')));
  private readonly lineaIp = viewChild<ElementRef<HTMLElement>>('lineaIp');

  protected readonly activo = signal<Activo | null>(null);
  protected readonly noEncontrado = signal(false);
  /** The asset failed to load for a reason other than "it does not exist" (network, 5xx, 403…) */
  protected readonly error = signal<string | null>(null);
  protected readonly cargando = signal(false);
  protected readonly eventos = signal<EventoActivo[]>([]);
  protected readonly totalEventos = signal(0);
  protected readonly pagina = signal(1);
  protected readonly cargandoLinea = signal(false);
  protected readonly areas = signal<OpcionBuscador[]>([]);
  protected readonly borrador = signal<BorradorActivo | null>(null);
  protected readonly guardando = signal(false);
  protected readonly guardado = signal(false);

  private readonly numero = computed(() => Number(this.id()) || 0);
  protected readonly urlQr = computed(() => urlFicha(window.location.origin, this.numero()));
  protected readonly migas = computed<Miga[]>(() => [
    { etiqueta: 'Inventario', ruta: '/inventario' }, { etiqueta: this.activo()?.codigo_activo ?? 'Activo' },
  ]);
  protected readonly descripcion = computed(() => {
    const a = this.activo();
    if (!a) return '';
    const n = (c: number | undefined, uno: string, varios: string) => `${c ?? 0} ${c === 1 ? uno : varios}`;
    return `${n(a.total_atenciones, 'atención vinculada', 'atenciones vinculadas')} · ${n(a.total_vencimientos, 'vencimiento', 'vencimientos')}`;
  });

  constructor() {
    effect(() => {
      this.numero();
      this.pagina();
      untracked(() => void this.cargarLinea());
    });
  }

  ngOnInit(): void {
    void this.cargar();
  }

  protected rutaArea(a: Activo): string {
    return (a.ruta_area?.length ? a.ruta_area : [a.area_nombre]).join(' › ');
  }

  protected marcaModelo(a: Activo): string {
    return [a.marca, a.modelo].filter(Boolean).join(' ');
  }

  protected async cargar(): Promise<void> {
    if (!this.numero()) {
      this.noEncontrado.set(true);
      return;
    }
    this.cargando.set(true);
    try {
      this.activo.set(await this.servicio.ver(this.numero()));
      this.error.set(null);
    } catch (e) {
      // Only a real 404 means "not found"; anything else can be retried
      if (esNoEncontrado(e)) this.noEncontrado.set(true);
      else this.error.set(e instanceof Error ? e.message : 'No se pudo cargar la información.');
    } finally {
      this.cargando.set(false);
    }
  }

  /** A maintenance registro was added from the plans card: show it in the timeline */
  protected recargarLinea(): void {
    if (this.pagina() === 1) void this.cargarLinea();
    else this.pagina.set(1);
  }

  private async cargarLinea(): Promise<void> {
    if (!this.numero()) return;
    this.cargandoLinea.set(true);
    try {
      const linea = await this.servicio.historial(this.numero(), this.pagina(), POR_PAGINA);
      this.eventos.set(linea.items);
      this.totalEventos.set(linea.total);
    } catch {
      this.eventos.set([]);
    } finally {
      this.cargandoLinea.set(false);
    }
  }

  protected async editar(): Promise<void> {
    const a = this.activo();
    if (!a) return;
    this.borrador.set(borradorDe(a));
    if (!this.areas().length) {
      try {
        this.areas.set(opcionesArea(await this.jerarquia.arbol()));
      } catch (e) {
        this.notificaciones.error(e, 'No se cargaron las áreas');
      }
    }
  }

  protected async guardar(): Promise<void> {
    const b = this.borrador();
    const a = this.activo();
    if (!b || !a) return;
    const problema = validarBorrador(b);
    if (problema) return this.notificaciones.aviso(problema);
    this.guardando.set(true);
    try {
      this.activo.set(await this.servicio.actualizar(a.id, cambiosActivo(a, datosActivo(b))));
      this.notificaciones.exito('Activo guardado.');
      await confirmarGuardado(this.guardado);
      this.borrador.set(null);
      this.pagina.set(1);
      await this.cargarLinea();
    } catch (e) {
      this.notificaciones.error(e, 'No se guardó el activo');
    } finally {
      this.guardando.set(false);
    }
  }

  /** Prints only the QR label (print CSS in styles.css, `.zona-impresion`) */
  /** Nueva atención with this asset and its área already chosen */
  protected registrarSoporte(a: Activo): void {
    void this.router.navigate(['/soporte/atenciones/nueva'], { queryParams: consultaNuevaAtencion(a) });
  }

  /** Jumps to the data (IP / MAC) and the timeline, and moves the focus there */
  protected verLinea(): void {
    const destino = this.lineaIp()?.nativeElement;
    if (!destino) return;
    destino.scrollIntoView({ behavior: prefiereMenosMovimiento() ? 'auto' : 'smooth', block: 'start' });
    destino.focus({ preventScroll: true });
  }

  protected imprimir(): void {
    document.body.classList.add('imprimiendo');
    window.addEventListener('afterprint', () => document.body.classList.remove('imprimiendo'), { once: true });
    window.print();
  }
}

