import { esNoEncontrado } from '../../core/errores';
import { Component, computed, DestroyRef, inject, input, OnInit, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { Router, RouterLink } from '@angular/router';
import { BotonGuardarDirective } from '../../compartido/boton-guardar.directive';
import { EstadoChipComponent } from '../../compartido/estado-chip.component';
import { EstadoErrorComponent } from '../../compartido/estado-error.component';
import { EstadoVacioComponent } from '../../compartido/estado-vacio.component';
import { FechaPipe } from '../../compartido/fecha.pipe';
import { IconoComponent } from '../../compartido/icono.component';
import { ModalComponent } from '../../compartido/modal.component';
import { Miga, PageHeaderComponent } from '../../compartido/page-header.component';
import { Acta, ActasService, ItemActa, TipoFirma } from '../../core/actas.service';
import { AuthService } from '../../core/auth.service';
import { ConfirmacionService } from '../../core/confirmacion.service';
import { descargarBlob } from '../../core/exportar';
import { comprimirFoto } from '../../core/fotos';
import { InsumosService } from '../../core/insumos.service';
import { JerarquiaService } from '../../core/jerarquia.service';
import { NotificacionesService } from '../../core/notificaciones.service';
import { PermisosService } from '../../core/permisos.service';
import { cantidadConUnidad } from '../inventario/insumos';
import { NOMBRE_TIPO_ACTIVO } from '../inventario/inventario';
import { ActaFormComponent, cargarDatosFormActa, DatosFormActa } from './acta-form.component';
import {
  AccionActa, accionesActa, BorradorActa, borradorDeActa, descripcionActivo, ESTILOS_ESTADO_ACTA, ESTILOS_TIPO_ACTA, nombrePdf, payloadActa,
  textoEstadoDestino, textosActa, validarBorradorActa, validarMotivo,
} from './actas';
import { FirmaPadComponent } from './firma-pad.component';

/**
 * Detail of an acta (`/actas/:id`, container), entrega or devolución (labels follow the tipo: in a
 * devolución the receptor fields are who returns and the emisor is Sistemas receiving). Actions by estado: a borrador is edited,
 * deleted or emitted (numbered, assets moved, stock taken); an emitida acta gets its PDF and the
 * receptor's signature (drawn on the pad or photographed) and only the Jefe can annul it (with a
 * motivo); an anulada acta only shows its PDF. The PDF is fetched with the token as a blob.
 */
@Component({
  selector: 'app-acta-detalle',
  imports: [FormsModule, RouterLink, PageHeaderComponent, EstadoChipComponent, EstadoErrorComponent, EstadoVacioComponent, FechaPipe, IconoComponent, ModalComponent,
    BotonGuardarDirective, ActaFormComponent, FirmaPadComponent],
  template: `
    <app-page-header [titulo]="titulo()" [migas]="migas()" [descripcion]="descripcion()">
      <div acciones class="contents">
      @if (acta(); as a) {
        @for (c of acciones(); track c) {
          @switch (c) {
            @case ('pdf') {
              <button type="button" class="btn-secundario min-h-11" (click)="verPdf()"><app-icono nombre="ver" [tamano]="16" /> Ver PDF</button>
            }
            @case ('editar') {
              <button type="button" class="btn-secundario min-h-11" (click)="editar()"><app-icono nombre="editar" [tamano]="16" /> Editar</button>
            }
            @case ('eliminar') {
              <button type="button" class="btn-secundario min-h-11 text-critico-texto" (click)="eliminar()"><app-icono nombre="eliminar" [tamano]="16" /> Eliminar</button>
            }
            @case ('emitir') {
              <button type="button" class="btn-primario min-h-11" [disabled]="trabajando()" (click)="emitir()"><app-icono nombre="emitir" [tamano]="16" /> Emitir acta</button>
            }
            @case ('firma') {
              <button type="button" class="btn-primario min-h-11" (click)="abrirFirma()"><app-icono nombre="firma" [tamano]="16" /> {{ a.tiene_firma ? 'Cambiar firma' : 'Adjuntar firma' }}</button>
            }
            @case ('anular') {
              <button type="button" class="btn-secundario min-h-11 text-critico-texto" (click)="abrirAnular()"><app-icono nombre="anular" [tamano]="16" /> Anular</button>
            }
          }
        }
      }
      </div>
    </app-page-header>

    @if (acta(); as a) {
      @if (a.estado === 'anulada') {
        <div class="tarjeta mb-4 border-critico-punto bg-critico-fondo p-4 text-sm text-critico-texto" role="status">
          <p class="font-semibold">Acta anulada el {{ a.anulada_en | fecha: 'fechaHora' }}{{ a.anulada_por_nombre ? ' por ' + a.anulada_por_nombre : '' }}.</p>
          <p class="mt-1">Motivo: {{ a.motivo_anulacion }}</p>
          <p class="mt-1">{{ a.tipo === 'devolucion' ? 'Los activos volvieron a su área, responsable, ubicación y estado anteriores.' : 'Los activos volvieron a su área anterior y los insumos al stock.' }}</p>
        </div>
      } @else if (a.estado === 'borrador') {
        <div class="tarjeta mb-4 bg-superficie-2 p-4 text-sm text-texto-2" role="status">
          @if (a.tipo === 'devolucion') {
            Es un borrador: todavía no tiene número ni cambia nada. Al <b>emitirla</b> se numera, cada activo queda en depósito o de baja
            según su estado destino y sin responsable.
          } @else {
            Es un borrador: todavía no tiene número ni cambia nada. Al <b>emitirla</b> se numera, los activos pasan al área y a quien recibe,
            y los insumos salen del stock.
          }
        </div>
      }

      <div class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <section class="tarjeta p-4" aria-labelledby="acta-datos">
          <div class="mb-3 flex flex-wrap items-center gap-2">
            <h2 id="acta-datos" class="text-sm font-semibold uppercase tracking-wide text-texto-3">Datos</h2>
            <app-estado-chip [estado]="a.tipo" [mapa]="estilosTipo" />
            <app-estado-chip [estado]="a.estado" [mapa]="estilos" />
          </div>
          @let t = textos();
          <dl class="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
            <div class="sm:col-span-2"><dt class="text-texto-3">{{ t.area }}</dt><dd class="text-texto">{{ rutaArea(a) }}</dd></div>
            <div><dt class="text-texto-3">{{ t.persona }}</dt><dd class="text-texto">{{ a.receptor_nombre }}</dd></div>
            <div><dt class="text-texto-3">CI y cargo</dt><dd class="text-texto">{{ [a.receptor_ci, a.receptor_cargo].filter(hay).join(' · ') || '—' }}</dd></div>
            <div><dt class="text-texto-3">Ubicación destino</dt><dd class="text-texto">{{ a.ubicacion_destino ?? 'Sin cambio' }}</dd></div>
            <div><dt class="text-texto-3">{{ t.emisor }}</dt><dd class="text-texto">{{ a.emisor_nombre }}</dd></div>
            <div><dt class="text-texto-3">{{ a.emitida_en ? 'Emitida' : 'Creada' }}</dt>
              <dd class="text-texto">{{ (a.emitida_en ?? a.created_at) | fecha: 'fechaHora' }}</dd></div>
            @if (a.observaciones) {
              <div class="sm:col-span-2"><dt class="text-texto-3">Observaciones</dt><dd class="whitespace-pre-line text-texto">{{ a.observaciones }}</dd></div>
            }
          </dl>
        </section>

        <section class="tarjeta flex flex-col gap-2 p-4" aria-labelledby="acta-firma">
          <h2 id="acta-firma" class="text-sm font-semibold uppercase tracking-wide text-texto-3">{{ textos().firma }}</h2>
          @if (urlFirma(); as url) {
            <img [src]="url" [alt]="textos().firma" class="max-h-28 w-full rounded-md border border-borde bg-papel object-contain p-2">
            <p class="text-xs text-texto-3">{{ a.firma_tipo === 'foto' ? 'Foto del acta firmada' : 'Firmada en pantalla' }}</p>
          } @else {
            <p class="text-sm text-texto-2">{{ a.estado === 'emitida' ? 'Todavía sin firma. Adjúntala para que salga en el PDF.' : 'Se adjunta después de emitir el acta.' }}</p>
          }
        </section>
      </div>

      <section class="mt-4" aria-labelledby="acta-lineas">
        <h2 id="acta-lineas" class="mb-2 text-sm font-semibold uppercase tracking-wide text-texto-3">{{ textos().lineas }} ({{ a.items?.length ?? 0 }})</h2>
        @if (a.items?.length) {
          <div class="superficie-lista">
            <table class="tabla tabla-lista tabla-apilada">
              <thead><tr><th scope="col">Código</th><th scope="col">Detalle</th>
                <th scope="col">{{ a.tipo === 'devolucion' ? 'Estado destino' : 'Cantidad' }}</th><th scope="col">Antes</th></tr></thead>
              <tbody>
                @for (i of a.items; track i.id) {
                  <tr>
                    <td>
                      @if (i.activo_id) {
                        <a class="toque font-mono font-semibold text-acento-texto hover:underline" [routerLink]="['/inventario/activos', i.activo_id]">{{ i.codigo_activo }}</a>
                      } @else {
                        <span class="font-mono font-semibold text-texto">{{ i.insumo_codigo }}</span>
                      }
                    </td>
                    <td data-etiqueta="Detalle">{{ detalle(i) }}</td>
                    @if (a.tipo === 'devolucion') {
                      <td data-etiqueta="Estado destino">{{ destino(i) }}</td>
                    } @else {
                      <td data-etiqueta="Cantidad">{{ cantidad(i) }}</td>
                    }
                    <td data-etiqueta="Antes">{{ antes(i) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <app-estado-vacio class="tarjeta" icono="acta" titulo="Sin líneas todavía"
                            [descripcion]="a.estado === 'borrador' && puedeEditar() ? 'Edita el borrador para agregar activos o insumos.' : ''" />
        }
      </section>
    } @else if (noEncontrado()) {
      <app-estado-vacio class="tarjeta" titulo="No encontramos esta acta"
                        descripcion="Puede que se haya eliminado el borrador. Vuelve a la lista de actas para buscarla." />
    } @else if (error()) {
      <app-estado-error titulo="No se pudo cargar el acta" [mensaje]="error()" [ocupado]="cargando()" (reintentar)="cargar()" />
    } @else {
      <p class="p-8 text-center text-sm text-texto-3">Cargando…</p>
    }

    <app-modal [abierto]="!!borrador()" titulo="Editar borrador" ancho="lg" (cerrar)="borrador.set(null)">
      @if (borrador(); as b) {
        @if (datosForm(); as d) {
          <app-acta-form [borrador]="b" [actaId]="acta()?.id ?? null" [areas]="d.areas" [opcionesActivos]="d.activos" [opcionesInsumos]="d.insumos"
                         (guardar)="guardar()" />
        } @else if (errorDatosForm()) {
          <app-estado-error titulo="No se cargaron las áreas, activos o insumos" [mensaje]="errorDatosForm()" [ocupado]="cargandoDatosForm()"
                            (reintentar)="cargarDatosForm()" />
        } @else {
          <p class="p-6 text-center text-sm text-texto-3">Cargando…</p>
        }
      }
      <ng-container pie>
        <button class="btn-secundario" (click)="borrador.set(null)">Cancelar</button>
        <button class="btn-primario" type="submit" form="form-acta" [disabled]="trabajando() || !datosForm()" [appBotonGuardar]="trabajando()">Guardar</button>
      </ng-container>
    </app-modal>

    <app-modal [abierto]="!!urlPdf()" [titulo]="'PDF · ' + titulo()" ancho="xl" [cerrarConFondo]="true" (cerrar)="cerrarPdf()">
      @if (urlPdfSegura(); as segura) {
        <iframe [src]="segura" title="Vista previa del acta en PDF" class="h-[70vh] w-full rounded-md border border-borde bg-papel"></iframe>
        <p class="mt-2 text-xs text-texto-3">Si tu celular no muestra la vista previa, ábrelo en otra pestaña o descárgalo.</p>
      }
      <ng-container pie>
        @if (urlPdf(); as url) {
          <a class="btn-secundario" [href]="url" target="_blank" rel="noopener">Abrir en otra pestaña</a>
          <button class="btn-primario" type="button" (click)="descargarPdf()"><app-icono nombre="descargar" [tamano]="16" /> Descargar</button>
        }
      </ng-container>
    </app-modal>

    <app-modal [abierto]="firmando()" [titulo]="textos().firma" ancho="md" (cerrar)="cerrarFirma()">
      @if (firmando()) {
        <div class="mb-3 flex gap-2" role="radiogroup" aria-label="Cómo adjuntar la firma">
          <button type="button" class="boton-filtro toque" role="radio" [attr.aria-checked]="modoFirma() === 'dibujada'" [attr.aria-pressed]="modoFirma() === 'dibujada'"
                  (click)="modoFirma.set('dibujada')"><app-icono nombre="firma" [tamano]="14" /> Firmar en pantalla</button>
          <button type="button" class="boton-filtro toque" role="radio" [attr.aria-checked]="modoFirma() === 'foto'" [attr.aria-pressed]="modoFirma() === 'foto'"
                  (click)="modoFirma.set('foto')"><app-icono nombre="camara" [tamano]="14" /> Foto del acta firmada</button>
        </div>
        @if (modoFirma() === 'dibujada') {
          <p class="mb-2 text-sm text-texto-2">Que {{ acta()?.receptor_nombre }} firme con el dedo dentro del recuadro.</p>
          <app-firma-pad />
        } @else {
          <div class="flex items-start gap-3">
            @if (vistaFoto(); as v) {
              <img [src]="v" alt="Foto elegida" class="h-24 w-24 shrink-0 rounded-md object-cover">
            } @else {
              <span class="flex h-24 w-24 shrink-0 items-center justify-center rounded-md bg-superficie-3 text-texto-3"><app-icono nombre="camara" [tamano]="26" /></span>
            }
            <div class="flex flex-wrap gap-2">
              <label class="btn-secundario btn-sm cursor-pointer">
                <app-icono nombre="camara" [tamano]="15" /> Tomar foto
                <input type="file" accept="image/*" capture="environment" class="sr-only" (change)="elegirFoto($event)">
              </label>
              <label class="btn-secundario btn-sm cursor-pointer">
                <app-icono nombre="galeria" [tamano]="15" /> Galería
                <input type="file" accept="image/*" class="sr-only" (change)="elegirFoto($event)">
              </label>
            </div>
          </div>
        }
      }
      <ng-container pie>
        <button class="btn-secundario" (click)="cerrarFirma()">Cancelar</button>
        <button class="btn-primario" type="button" [disabled]="trabajando()" [appBotonGuardar]="trabajando()" (click)="guardarFirma()">Guardar firma</button>
      </ng-container>
    </app-modal>

    <app-modal [abierto]="anulando()" titulo="Anular acta" ancho="md" (cerrar)="anulando.set(false)">
      @if (anulando()) {
        <form id="form-anular" (ngSubmit)="anular()">
          <p class="mb-3 text-sm text-texto-2">
            Los activos vuelven al área, responsable y ubicación que tenían antes de esta acta, y los insumos regresan al stock.
            El número se conserva y el acta queda marcada como anulada.
          </p>
          <label class="etiqueta" for="anular-motivo">Motivo *</label>
          <textarea id="anular-motivo" class="campo" rows="3" maxlength="300" required [(ngModel)]="motivo" name="motivo"
                    placeholder="Ej: se registró en el área equivocada"></textarea>
        </form>
      }
      <ng-container pie>
        <button class="btn-secundario" (click)="anulando.set(false)">Cancelar</button>
        <button class="btn-peligro" type="submit" form="form-anular" [disabled]="trabajando()" [appBotonGuardar]="trabajando()">Anular acta</button>
      </ng-container>
    </app-modal>
  `,
})
export class ActaDetalleComponent implements OnInit {
  private readonly servicio = inject(ActasService);
  private readonly insumos = inject(InsumosService);
  private readonly jerarquia = inject(JerarquiaService);
  private readonly permisos = inject(PermisosService);
  private readonly auth = inject(AuthService);
  private readonly notificaciones = inject(NotificacionesService);
  private readonly confirmacion = inject(ConfirmacionService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly router = inject(Router);

  /** Route param (withComponentInputBinding) */
  readonly id = input<string>('');

  protected readonly estilos = ESTILOS_ESTADO_ACTA;
  protected readonly puedeEditar = computed(() => this.permisos.puedeEditar('actas'));
  /** Annulling is a Jefe check: a developer passes it too (same rule as the API) */
  private readonly esJefe = computed(() => this.auth.actuaComoJefe());

  protected readonly acta = signal<Acta | null>(null);
  protected readonly noEncontrado = signal(false);
  /** The acta failed to load for a reason other than "it does not exist" (network, 5xx, 403…) */
  protected readonly error = signal<string | null>(null);
  protected readonly cargando = signal(false);
  protected readonly trabajando = signal(false);
  protected readonly borrador = signal<BorradorActa | null>(null);
  protected readonly datosForm = signal<DatosFormActa | null>(null);
  protected readonly errorDatosForm = signal<string | null>(null);
  protected readonly cargandoDatosForm = signal(false);

  protected readonly urlPdf = signal<string | null>(null);
  private blobPdf: Blob | null = null;
  protected readonly urlPdfSegura = computed<SafeResourceUrl | null>(() => {
    const url = this.urlPdf();
    return url ? this.sanitizer.bypassSecurityTrustResourceUrl(url) : null;
  });
  protected readonly urlFirma = signal<string | null>(null);

  protected readonly firmando = signal(false);
  protected readonly modoFirma = signal<TipoFirma>('dibujada');
  private fotoFirma: File | null = null;
  protected readonly vistaFoto = signal<string | null>(null);
  private readonly pad = viewChild(FirmaPadComponent);

  protected readonly anulando = signal(false);
  protected motivo = '';

  private readonly numero = computed(() => Number(this.id()) || 0);
  protected readonly titulo = computed(() => {
    const a = this.acta();
    return a ? (a.numero ?? `Borrador #${a.id}`) : 'Acta';
  });
  protected readonly migas = computed<Miga[]>(() => [{ etiqueta: 'Actas', ruta: '/actas' }, { etiqueta: this.titulo() }]);
  protected readonly textos = computed(() => textosActa(this.acta()?.tipo));
  protected readonly descripcion = computed(() => {
    const a = this.acta();
    return a ? `${a.receptor_nombre} · ${a.area_nombre}` : '';
  });
  protected readonly acciones = computed<AccionActa[]>(() => {
    const a = this.acta();
    return a ? accionesActa(a.estado, this.puedeEditar(), this.esJefe()) : [];
  });

  protected readonly hay = (v: string | null): boolean => !!v;
  protected readonly estilosTipo = ESTILOS_TIPO_ACTA;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.liberar(this.urlPdf());
      this.liberar(this.urlFirma());
      this.liberar(this.vistaFoto());
    });
  }

  ngOnInit(): void {
    void this.cargar();
  }

  private liberar(url: string | null): void {
    if (url) URL.revokeObjectURL(url);
  }

  protected async cargar(): Promise<void> {
    if (!this.numero()) {
      this.noEncontrado.set(true);
      return;
    }
    this.cargando.set(true);
    try {
      this.mostrar(await this.servicio.ver(this.numero()));
      this.error.set(null);
    } catch (e) {
      // Only a real 404 means "not found"; anything else can be retried
      if (esNoEncontrado(e)) this.noEncontrado.set(true);
      else this.error.set(mensajeDe(e));
    } finally {
      this.cargando.set(false);
    }
  }

  /** Shows the acta and (re)loads its signature thumbnail */
  private mostrar(a: Acta): void {
    this.acta.set(a);
    this.liberar(this.urlFirma());
    this.urlFirma.set(null);
    if (a.tiene_firma) {
      this.servicio.firma(a.id).then((b) => this.urlFirma.set(URL.createObjectURL(b)), () => this.urlFirma.set(null));
    }
  }

  protected rutaArea(a: Acta): string {
    return (a.ruta_area?.length ? a.ruta_area : [a.area_nombre]).join(' › ');
  }

  protected detalle(i: ItemActa): string {
    if (i.activo_id) {
      const tipo = i.activo_tipo ? NOMBRE_TIPO_ACTIVO[i.activo_tipo] : '';
      return [tipo, descripcionActivo(i)].filter(Boolean).join(' · ');
    }
    return i.insumo_nombre ?? '';
  }

  protected destino(i: ItemActa): string {
    return textoEstadoDestino(i.estado_destino) || '—';
  }

  protected cantidad(i: ItemActa): string {
    return i.insumo_id ? cantidadConUnidad(i.cantidad, i.unidad ?? 'unidad') : '1';
  }

  protected antes(i: ItemActa): string {
    if (!i.activo_id || !i.area_anterior_id) return '—';
    return [i.area_anterior_nombre, i.responsable_anterior].filter(Boolean).join(' · ') || '—';
  }

  /** What emitting does, per tipo (confirmation of "Emitir acta") */
  private consecuenciasEmitir(a: Acta, activos: number, insumos: number): string[] {
    if (a.tipo === 'devolucion') {
      const items = a.items ?? [];
      const deposito = items.filter((i) => i.estado_destino === 'en_deposito').length;
      const baja = items.filter((i) => i.estado_destino === 'baja').length;
      return [
        ...(deposito ? [`${deposito} ${deposito === 1 ? 'activo queda' : 'activos quedan'} en depósito en ${a.area_nombre}${a.ubicacion_destino ? ', en ' + a.ubicacion_destino : ''}.`] : []),
        ...(baja ? [`${baja} ${baja === 1 ? 'activo se da' : 'activos se dan'} de baja (mantienen su área).`] : []),
        'Todos quedan sin responsable.',
      ];
    }
    return [
      ...(activos ? [`${activos} ${activos === 1 ? 'activo pasa' : 'activos pasan'} a esa área y a ese responsable${a.ubicacion_destino ? ', en ' + a.ubicacion_destino : ''}.`] : []),
      ...(insumos ? [`${insumos} ${insumos === 1 ? 'insumo sale' : 'insumos salen'} del stock.`] : []),
    ];
  }

  // --- borrador -----------------------------------------------------------------------------

  protected async editar(): Promise<void> {
    const a = this.acta();
    if (!a) return;
    this.borrador.set(borradorDeActa(a));
    this.datosForm.set(null);
    this.errorDatosForm.set(null);
    await this.cargarDatosForm();
  }

  /** Options of the edit form; a failure shows the error with Reintentar instead of "Cargando…" */
  protected async cargarDatosForm(): Promise<void> {
    this.cargandoDatosForm.set(true);
    try {
      this.datosForm.set(await cargarDatosFormActa(this.jerarquia, this.servicio, this.insumos));
      this.errorDatosForm.set(null);
    } catch (e) {
      this.errorDatosForm.set(mensajeDe(e));
    } finally {
      this.cargandoDatosForm.set(false);
    }
  }

  protected async guardar(): Promise<void> {
    const b = this.borrador();
    const a = this.acta();
    if (!b || !a) return;
    const problema = validarBorradorActa(b);
    if (problema) return this.notificaciones.aviso(problema);
    this.trabajando.set(true);
    try {
      this.mostrar(await this.servicio.actualizar(a.id, payloadActa(b)));
      this.notificaciones.exito('Borrador guardado.');
      this.borrador.set(null);
    } catch (e) {
      this.notificaciones.error(e, 'No se guardó el borrador');
    } finally {
      this.trabajando.set(false);
    }
  }

  protected async eliminar(): Promise<void> {
    const a = this.acta();
    if (!a) return;
    const ok = await this.confirmacion.pedir({ titulo: 'Eliminar borrador', mensaje: `El borrador #${a.id} se elimina con sus líneas.` });
    if (!ok) return;
    try {
      await this.servicio.eliminar(a.id);
      this.notificaciones.exito('Borrador eliminado.');
      await this.router.navigate(['/actas']);
    } catch (e) {
      this.notificaciones.error(e, 'No se eliminó el borrador');
    }
  }

  protected async emitir(): Promise<void> {
    const a = this.acta();
    if (!a) return;
    const problema = validarBorradorActa(borradorDeActa(a), true);
    if (problema) return this.notificaciones.aviso(problema);
    const items = a.items ?? [];
    const activos = items.filter((i) => i.activo_id).length;
    const insumos = items.filter((i) => i.insumo_id).length;
    const ok = await this.confirmacion.pedir({
      titulo: 'Emitir acta',
      mensaje: a.tipo === 'devolucion'
        ? `Se asigna el número del acta y se registra la devolución de ${a.receptor_nombre}.`
        : `Se asigna el número del acta y se registra la entrega a ${a.receptor_nombre} (${a.area_nombre}).`,
      consecuencias: [
        ...this.consecuenciasEmitir(a, activos, insumos),
        'Después ya no se edita: si hay un error, la Jefatura puede anularla.',
      ],
      aceptar: 'Sí, emitir',
      peligro: false,
    });
    if (!ok) return;
    this.trabajando.set(true);
    try {
      const emitida = await this.servicio.emitir(a.id);
      this.mostrar(emitida);
      this.notificaciones.exito(`Acta ${emitida.numero} emitida.`);
    } catch (e) {
      this.notificaciones.error(e, 'No se emitió el acta');
      await this.cargar();
    } finally {
      this.trabajando.set(false);
    }
  }

  // --- PDF ----------------------------------------------------------------------------------

  protected async verPdf(): Promise<void> {
    const a = this.acta();
    if (!a) return;
    try {
      this.blobPdf = await this.servicio.pdf(a.id);
      this.liberar(this.urlPdf());
      this.urlPdf.set(URL.createObjectURL(this.blobPdf));
    } catch (e) {
      this.notificaciones.error(e, 'No se generó el PDF');
    }
  }

  protected descargarPdf(): void {
    const a = this.acta();
    if (a && this.blobPdf) descargarBlob(nombrePdf(a), this.blobPdf);
  }

  protected cerrarPdf(): void {
    this.liberar(this.urlPdf());
    this.urlPdf.set(null);
    this.blobPdf = null;
  }

  // --- firma --------------------------------------------------------------------------------

  protected abrirFirma(): void {
    this.modoFirma.set('dibujada');
    this.fotoFirma = null;
    this.liberar(this.vistaFoto());
    this.vistaFoto.set(null);
    this.firmando.set(true);
  }

  protected cerrarFirma(): void {
    this.firmando.set(false);
  }

  protected elegirFoto(evento: Event): void {
    const campo = evento.target as HTMLInputElement;
    const archivo = campo.files?.[0];
    campo.value = '';
    if (!archivo) return;
    if (!archivo.type.startsWith('image/')) return this.notificaciones.aviso('Elige una imagen.');
    this.fotoFirma = archivo;
    this.liberar(this.vistaFoto());
    this.vistaFoto.set(URL.createObjectURL(archivo));
  }

  protected async guardarFirma(): Promise<void> {
    const a = this.acta();
    if (!a) return;
    let imagen: Blob | null;
    let nombre: string;
    if (this.modoFirma() === 'dibujada') {
      imagen = (await this.pad()?.exportar()) ?? null;
      nombre = 'firma.png';
      if (!imagen) return this.notificaciones.aviso('Firma dentro del recuadro antes de guardar.');
    } else {
      if (!this.fotoFirma) return this.notificaciones.aviso('Toma o elige la foto del acta firmada.');
      imagen = await comprimirFoto(this.fotoFirma);
      nombre = 'firma.jpg';
    }
    this.trabajando.set(true);
    try {
      this.mostrar(await this.servicio.subirFirma(a.id, this.modoFirma(), imagen, nombre));
      this.notificaciones.exito('Firma guardada: ya sale en el PDF.');
      this.firmando.set(false);
    } catch (e) {
      this.notificaciones.error(e, 'No se guardó la firma');
    } finally {
      this.trabajando.set(false);
    }
  }

  // --- anular -------------------------------------------------------------------------------

  protected abrirAnular(): void {
    this.motivo = '';
    this.anulando.set(true);
  }

  protected async anular(): Promise<void> {
    const a = this.acta();
    if (!a) return;
    const problema = validarMotivo(this.motivo);
    if (problema) return this.notificaciones.aviso(problema);
    const ok = await this.confirmacion.pedir({
      titulo: `Anular ${a.numero}`,
      mensaje: a.tipo === 'devolucion' ? 'El acta queda anulada y se deshace la devolución.' : 'El acta queda anulada y se deshace la entrega.',
      consecuencias: a.tipo === 'devolucion'
        ? ['Los activos vuelven a su área, responsable, ubicación y estado anteriores (si alguno cambió después, no se anula).']
        : [
          'Los activos vuelven a su área, responsable y ubicación anteriores (si alguno cambió después, no se anula).',
          'Los insumos regresan al stock con una entrada de compensación.',
        ],
      aceptar: 'Sí, anular',
    });
    if (!ok) return;
    this.trabajando.set(true);
    try {
      this.mostrar(await this.servicio.anular(a.id, this.motivo.trim()));
      this.notificaciones.exito(`Acta ${a.numero} anulada.`);
      this.anulando.set(false);
    } catch (e) {
      this.notificaciones.error(e, 'No se anuló el acta');
    } finally {
      this.trabajando.set(false);
    }
  }
}


function mensajeDe(e: unknown): string {
  return e instanceof Error ? e.message : 'No se pudo cargar la información.';
}
