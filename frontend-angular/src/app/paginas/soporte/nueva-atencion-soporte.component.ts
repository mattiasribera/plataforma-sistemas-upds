import { Component, computed, HostListener, inject, input, OnInit, signal, viewChild } from '@angular/core';
import { BotonGuardarDirective } from '../../compartido/boton-guardar.directive';
import { confirmarGuardado } from '../../compartido/guardado';
import { ModalComponent } from '../../compartido/modal.component';
import { PageHeaderComponent, Miga } from '../../compartido/page-header.component';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { ConfirmacionService } from '../../core/confirmacion.service';
import { CatalogosService } from '../../core/catalogos.service';
import { NotificacionesService } from '../../core/notificaciones.service';
import {
  ArbolJerarquia, NuevaAtencionSoporte, SoporteService, UsuarioSoporte,
} from '../../core/soporte.service';
import { preseleccionNuevaAtencion } from './preseleccion-atencion';
import { NuevaAtencionSoporteFormComponent } from './nueva-atencion-soporte-form.component';
import { EstadoParecidas, ParecidasSoporteComponent } from './parecidas-soporte.component';
import { agruparParecidas, Parecida } from './parecidas-soporte';
import { destinosDeArbol } from './selector-area-soporte.component';

/** Own tickets read per category: enough history for the panel, one request */
const POR_PAGINA_PARECIDAS = 200;

/**
 * Nueva atención de Soporte: one attention at a time, always solved
 * (POST /api/atenciones/batch with one row). Beside the form, "Tus atenciones
 * parecidas" lists the user's own solved tickets of the chosen category; picking
 * one fills the description and the solution. On phones the panel opens as a sheet.
 */
@Component({
  selector: 'app-nueva-atencion-soporte',
  host: { class: 'block' },
  imports: [BotonGuardarDirective, ModalComponent, PageHeaderComponent, ParecidasSoporteComponent, RouterLink, NuevaAtencionSoporteFormComponent],
  template: `
    <!-- Desktop: pinned under the top bar (the avisos bell); negative offsets cancel the padding of main.contenido-ruta.
         Phones keep it in the flow: pinned it would take a third of the screen -->
    <app-page-header class="lg:sticky lg:-top-6 lg:z-10 lg:-mx-6 lg:-mt-6 lg:bg-fondo lg:px-6 lg:pt-6 lg:pb-3 lg:shadow-[0_1px_0_var(--color-borde)]"
                     titulo="Nueva atención" [migas]="migas">
      <a acciones class="btn-secundario min-h-11" routerLink="/soporte/atenciones">Volver a la lista</a>
    </app-page-header>

    @if (cargando()) {
      <p class="text-sm text-texto-3">Cargando…</p>
    } @else if (errorCarga()) {
      <div class="tarjeta border-critico-punto/40 bg-critico-fondo p-4 text-sm text-critico-texto">
        No se pudo abrir el formulario: {{ errorCarga() }}
        <button class="btn-secundario btn-sm ml-2" (click)="cargar()">Reintentar</button>
      </div>
    } @else {
      <div class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        <div>
          @if (errorEnvio()) {
            <p class="mb-3 rounded-control bg-critico-fondo px-3 py-2 text-sm text-critico-texto" role="alert">{{ errorEnvio() }}</p>
          }
          <app-nueva-atencion-soporte-form
            [destinos]="destinos()" [usuarios]="colaboradores()" [miUsuarioId]="miUsuarioId()"
            [feriados]="catalogos.mapaFeriados()" [preseleccion]="preseleccion()" [categoriaInicial]="categoriaParam() ?? null"
            [cantidadParecidas]="estadoParecidas() === 'listo' ? parecidas().length : null"
            (categoriaCambio)="cambiarCategoria($event)" (verParecidas)="hojaAbierta.set(true)" (registrarAtencion)="registrar($event)" />
        </div>
        <aside class="tarjeta sticky top-20 hidden max-h-[calc(100dvh-16rem)] overflow-hidden lg:flex lg:flex-col">
          <app-parecidas-soporte class="flex-1" [categoria]="categoria()" [estado]="estadoParecidas()" [items]="parecidas()" [usada]="usada()"
                                 (elegir)="usar($event)" (reintentar)="cargarParecidas()" />
        </aside>
      </div>
      <!-- Pinned to the very bottom of the screen, the button in the corner: the negative bottom and margins
           cancel the padding of main.contenido-ruta, which sticky positioning would otherwise leave blank -->
      <div class="barra-acciones sticky -bottom-4 z-10 mt-4 -mb-4 md:-mx-4 md:border-t md:border-borde md:bg-superficie md:px-4 md:py-3 lg:-bottom-6 lg:-mx-6 lg:-mb-6 lg:px-6">
        @if (faltan().length) {
          <span class="mr-auto min-w-0 text-xs text-texto-3" id="na-faltan" aria-live="polite">Falta {{ faltan().join(', ') }}.</span>
        } @else {
          <span class="mr-auto hidden text-xs text-texto-3 sm:inline">Se registra a tu nombre.</span>
        }
        <button class="btn-primario min-h-11 shrink-0 whitespace-nowrap" type="submit" form="form-nueva-atencion" [disabled]="enviando() || faltan().length > 0"
                [attr.aria-describedby]="faltan().length ? 'na-faltan' : null" [appBotonGuardar]="enviando()" [guardado]="guardado()" textoGuardado="Registrada">
          Registrar atención
        </button>
      </div>
      <app-modal [abierto]="hojaAbierta()" titulo="Tus atenciones parecidas" [cerrarConFondo]="true" (cerrar)="hojaAbierta.set(false)">
        <app-parecidas-soporte [enHoja]="true" [categoria]="categoria()" [estado]="estadoParecidas()" [items]="parecidas()" [usada]="usada()"
                               (elegir)="usar($event)" (reintentar)="cargarParecidas()" />
      </app-modal>
    }
  `,
})
export class NuevaAtencionSoporteComponent implements OnInit {
  protected readonly migas: Miga[] = [{ etiqueta: 'Atenciones de soporte', ruta: '/soporte/atenciones' }, { etiqueta: 'Nueva atención' }];
  private readonly auth = inject(AuthService);
  private readonly soporte = inject(SoporteService);
  private readonly notificaciones = inject(NotificacionesService);
  private readonly confirmacion = inject(ConfirmacionService);
  /** Feriados for the date picker (the layout loads every catalog once) */
  protected readonly catalogos = inject(CatalogosService);

  private readonly formulario = viewChild(NuevaAtencionSoporteFormComponent);
  /** Required fields the form still lacks; empty before the form renders, so the button never flashes enabled */
  protected readonly faltan = computed(() => this.formulario()?.faltan() ?? ['área', 'categoría', 'descripción', 'solución']);

  protected readonly arbol = signal<ArbolJerarquia | null>(null);
  protected readonly usuarios = signal<UsuarioSoporte[]>([]);
  protected readonly cargando = signal(true);
  protected readonly errorCarga = signal('');
  protected readonly errorEnvio = signal('');
  protected readonly enviando = signal(false);
  /** The primary button shows "✓ Registrada" for a moment after a save (confirmarGuardado) */
  protected readonly guardado = signal(false);

  protected readonly categoria = signal('');
  protected readonly parecidas = signal<Parecida[]>([]);
  protected readonly estadoParecidas = signal<EstadoParecidas>('inactivo');
  /** Key of the similar ticket last copied into the form */
  protected readonly usada = signal<string | null>(null);
  protected readonly hojaAbierta = signal(false);
  /** Ignores answers of a category the user already left */
  private pedidoParecidas = 0;

  /** `?area_id=` from the asset ficha (withComponentInputBinding) */
  readonly areaParam = input<string | undefined>(undefined, { alias: 'area_id' });
  /** `?categoria=` from "Registrar una parecida" on a ticket (the form checks it is a known one) */
  readonly categoriaParam = input<string | undefined>(undefined, { alias: 'categoria' });
  protected readonly preseleccion = computed(() =>
    this.arbol() ? preseleccionNuevaAtencion(undefined, this.areaParam(), this.destinos(), null) : null,
  );

  protected readonly miUsuarioId = computed(() => this.auth.perfil()?.usuario_id ?? null);
  protected readonly destinos = computed(() => destinosDeArbol(this.arbol()));
  /** Django leaves the current user out of the collaborator list */
  protected readonly colaboradores = computed(() => this.usuarios().filter((u) => u.id !== this.miUsuarioId()));

  /** Route guard (canDeactivate): a half-written attention asks before it is lost */
  async puedeSalir(): Promise<boolean> {
    if (!this.formulario()?.conCambios() || this.enviando()) return true;
    return this.confirmacion.pedir({
      titulo: '¿Salir sin registrar?', mensaje: 'Lo que escribiste en esta atención no se guarda.', aceptar: 'Salir sin registrar', peligro: false,
    });
  }

  /** Closing or reloading the tab: the browser asks with its own dialog */
  @HostListener('window:beforeunload', ['$event'])
  protected alCerrarPestana(evento: BeforeUnloadEvent): void {
    if (this.formulario()?.conCambios()) evento.preventDefault();
  }

  ngOnInit(): void {
    void this.cargar();
  }

  protected async cargar(): Promise<void> {
    this.cargando.set(true);
    this.errorCarga.set('');
    try {
      const [arbol, usuarios] = await Promise.all([this.soporte.arbol(), this.soporte.usuarios()]);
      this.usuarios.set(usuarios);
      this.arbol.set(arbol);
    } catch (e) {
      this.errorCarga.set(e instanceof Error ? e.message : String(e));
    } finally {
      this.cargando.set(false);
    }
  }

  protected cambiarCategoria(categoria: string): void {
    this.categoria.set(categoria);
    this.usada.set(null);
    void this.cargarParecidas();
  }

  /** Own tickets only, also for a Jefe (who could otherwise read the whole team's) */
  protected async cargarParecidas(): Promise<void> {
    const pedido = ++this.pedidoParecidas;
    const categoria = this.categoria();
    const usuarioId = this.miUsuarioId();
    if (!categoria || usuarioId === null) {
      this.parecidas.set([]);
      this.estadoParecidas.set('inactivo');
      return;
    }
    this.estadoParecidas.set('cargando');
    try {
      const pagina = await this.soporte.paginaAtenciones({ q: '', categoria, mes: '', usuarioId }, 1, POR_PAGINA_PARECIDAS);
      if (pedido !== this.pedidoParecidas) return;
      this.parecidas.set(agruparParecidas(pagina.items.filter((a) => a.usuario_id === usuarioId)));
      this.estadoParecidas.set('listo');
    } catch {
      // Only a shortcut: the form keeps working without it
      if (pedido === this.pedidoParecidas) this.estadoParecidas.set('error');
    }
  }

  protected usar(p: Parecida): void {
    this.formulario()?.aplicarSugerencia(p.descripcion, p.solucion);
    this.usada.set(p.clave);
    this.hojaAbierta.set(false);
  }

  protected async registrar(atencion: NuevaAtencionSoporte): Promise<void> {
    this.enviando.set(true);
    this.errorEnvio.set('');
    try {
      await this.soporte.registrarLote([atencion]);
      this.notificaciones.exito('Atención registrada');
      await confirmarGuardado(this.guardado);
      this.formulario()?.limpiar();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      this.errorEnvio.set(e instanceof Error ? e.message : 'No se pudo registrar la atención. Revisa la conexión y reintenta.');
    } finally {
      this.enviando.set(false);
    }
  }
}
