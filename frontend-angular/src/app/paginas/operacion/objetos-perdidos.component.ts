import { Component, computed, inject, input, OnDestroy, OnInit, signal } from '@angular/core';
import { EstadoVacioComponent } from '../../compartido/estado-vacio.component';
import { FechaPipe } from '../../compartido/fecha.pipe';
import { FormsModule } from '@angular/forms';
import { environment } from '../../../environments/environment';
import { normalizar } from '../../compartido/buscador.component';
import { IconoComponent } from '../../compartido/icono.component';
import { AccionFila } from '../../compartido/acciones-fila';
import { AccionesFilaComponent } from '../../compartido/acciones-fila.component';
import { FiltroBarra } from '../../compartido/barra-filtros';
import { BarraFiltrosComponent } from '../../compartido/barra-filtros.component';
import { ModalComponent } from '../../compartido/modal.component';
import { AuthService } from '../../core/auth.service';
import { PermisosService } from '../../core/permisos.service';
import { CatalogosService } from '../../core/catalogos.service';
import { fechaActual, horaActual } from '../../core/fechas';
import { comprimirFoto } from '../../core/fotos';
import { ObjetoPerdido } from '../../core/modelos';
import { DIAS_CUSTODIA, EstadoObjetoVisible, estadoVisible } from '../../core/objetos';
import { NotificacionesService } from '../../core/notificaciones.service';
import { ApiService } from '../../core/api.service';
import { EstadoChipComponent } from '../../compartido/estado-chip.component';
import { ConfirmacionService } from '../../core/confirmacion.service';

/** Photos downloaded at the same time (each one is an authenticated request) */
const DESCARGAS_SIMULTANEAS = 6;
/** Nombres frecuentes para elegir con un toque */
const SUGERENCIAS = [
  'Celular', 'Cargador', 'Memoria USB', 'Mochila', 'Billetera', 'Audífonos', 'Llaves', 'Carnet / credencial',
  'Lentes', 'Cuaderno', 'Calculadora', 'Mouse', 'Botella / termo', 'Chamarra', 'Paraguas',
];
/** La Paz no tiene horario de verano: siempre UTC-4 */
const DESFASE_LA_PAZ = '-04:00';

interface FormRegistro { nombre: string; descripcion: string; ambienteId: number | null; fechaHora: string; foto: File | null; vista: string | null }
interface FormEntrega { objeto: ObjetoPerdido; entregadoA: string; documento: string; observacion: string; foto: File | null; vista: string | null }

/**
 * Objetos perdidos: se registra lo encontrado (nombre, laboratorio, fecha y
 * hora, foto) y, al devolverlo, a quién se entregó con la foto de la entrega.
 * Las fotos se guardan en un bucket privado y se ven con enlaces temporales.
 */
@Component({
  selector: 'app-objetos-perdidos',
  imports: [EstadoVacioComponent, BarraFiltrosComponent, AccionesFilaComponent, FormsModule, IconoComponent, ModalComponent, FechaPipe, EstadoChipComponent],
  template: `
    <header class="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 class="text-2xl font-bold">Objetos perdidos</h1>
        <p class="mt-0.5 text-sm text-slate-600">Registra lo encontrado en los laboratorios con su foto, y la entrega a su dueño con otra foto.</p>
      </div>
      @if (puedeRegistrar()) {
        <button class="btn-primario" (click)="nuevo()"><app-icono nombre="agregar" [tamano]="16" /> Registrar objeto</button>
      }
    </header>

    <app-barra-filtros etiqueta="Filtros de objetos" placeholder="Buscar objeto o persona" [(busqueda)]="busqueda"
                       [filtros]="filtrosBarra()" (elegir)="filtroLab.set($any($event.valor))" (limpiar)="limpiarFiltros()">
      <div class="flex h-9 max-w-full overflow-x-auto rounded-lg bg-superficie-3 p-0.5" role="group" aria-label="Estado">
        @for (f of filtros; track f.valor) {
          <button type="button" class="toque rounded-md px-3 text-sm font-medium whitespace-nowrap transition" [attr.aria-pressed]="filtroEstado() === f.valor"
                  [class]="filtroEstado() === f.valor ? 'bg-superficie text-acento-texto shadow-sombra-1' : 'text-texto-2'"
                  (click)="filtroEstado.set(f.valor)">{{ f.texto }} <span class="font-mono text-xs text-texto-3">{{ cuenta(f.valor) }}</span></button>
        }
      </div>
    </app-barra-filtros>

    <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      @for (o of filtrados(); track o.id) {
        <article class="fila tarjeta flex flex-col overflow-hidden">
          <button type="button" class="relative block aspect-[4/3] w-full bg-slate-100" (click)="verFoto(o.foto_path, o.nombre)" [attr.aria-label]="'Ver foto de ' + o.nombre">
            @if (o.foto_path && urls().get(o.foto_path); as url) {
              <img [src]="url" [alt]="o.nombre" class="h-full w-full object-cover" loading="lazy">
            } @else if (o.fotos_borradas_en) {
              <span class="flex h-full flex-col items-center justify-center gap-1 text-xs text-slate-400">
                <app-icono nombre="camara" [tamano]="24" /> Foto borrada (más de 9 meses)
              </span>
            } @else {
              <span class="flex h-full items-center justify-center text-slate-400"><app-icono nombre="camara" [tamano]="28" /></span>
            }
            <span class="absolute top-2 left-2"><app-estado-chip [estado]="estadoDe(o)" [titulo]="estadoDe(o) === 'vencido' ? tituloVencido : ''" /></span>
          </button>
          <div class="flex flex-1 flex-col gap-1 p-3">
            <p class="font-semibold">{{ o.nombre }}</p>
            @if (o.descripcion) { <p class="text-sm text-slate-600">{{ o.descripcion }}</p> }
            <p class="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
              <span class="inline-flex items-center gap-1 font-semibold text-slate-700"><span class="h-2 w-2 rounded-full" [style.background]="o.ambiente?.color"></span>{{ o.ambiente?.codigo }}</span>
              <span>Encontrado {{ o.encontrado_en | fecha: 'fechaHora' }}</span>
              @if (o.encontro?.nombre_completo) { <span>por {{ o.encontro?.nombre_completo }}</span> }
            </p>

            @if (o.estado === 'entregado') {
              <div class="mt-2 flex gap-2 rounded-lg bg-emerald-50 p-2">
                @if (o.foto_entrega_path) {
                  <button type="button" class="h-14 w-14 shrink-0 overflow-hidden rounded-md bg-slate-200" (click)="verFoto(o.foto_entrega_path, 'Entrega de ' + o.nombre)" aria-label="Ver foto de la entrega">
                    @if (urls().get(o.foto_entrega_path); as url) { <img [src]="url" alt="Foto de la entrega" class="h-full w-full object-cover" loading="lazy"> }
                  </button>
                }
                <div class="text-xs text-emerald-900">
                  <p>Entregado a <b>{{ o.entregado_a }}</b>{{ o.entregado_documento ? ' (CI ' + o.entregado_documento + ')' : '' }}</p>
                  <p>{{ o.entregado_en | fecha: 'fechaHora' }}{{ o.entrego?.nombre_completo ? ' · por ' + o.entrego?.nombre_completo : '' }}</p>
                  @if (o.observacion_entrega) { <p class="text-emerald-800">{{ o.observacion_entrega }}</p> }
                </div>
              </div>
            }

            <div class="mt-auto flex justify-end pt-2">
              <app-acciones-fila [acciones]="o.estado === 'en_custodia' ? accionesCustodia() : accionesOtras()" [nombre]="o.nombre"
                                 (elegir)="$event === 'entregar' ? abrirEntrega(o) : eliminar(o)" />
            </div>
          </div>
        </article>
      } @empty {
        @if (cargando()) {
          <p class="tarjeta py-10 text-center text-sm text-slate-600 sm:col-span-2 xl:col-span-3">Cargando…</p>
        } @else if (!objetos().length) {
          <app-estado-vacio class="tarjeta sm:col-span-2 xl:col-span-3" icono="objeto" titulo="No hay objetos registrados"
                            descripcion="Cuando alguien deje un objeto olvidado en un laboratorio, regístralo aquí."
                            accion="Registrar objeto" (accionar)="nuevo()" />
        } @else {
          <app-estado-vacio class="tarjeta sm:col-span-2 xl:col-span-3" variante="sin-resultados" titulo="Ningún objeto coincide con los filtros"
                            descripcion="Prueba con otro estado, laboratorio o texto, o limpia los filtros." accion="Limpiar filtros" (accionar)="limpiarFiltros()" />
        }
      }
    </div>

    <!-- REGISTRAR -->
    <app-modal [abierto]="!!registro()" titulo="Registrar objeto perdido" ancho="md" (cerrar)="registro.set(null)">
      @if (registro(); as f) {
        <form class="space-y-3" id="form-objeto" (ngSubmit)="guardarRegistro()">
          <div>
            <label class="etiqueta" for="obj-nombre">¿Qué se encontró? *</label>
            <input id="obj-nombre" class="campo" maxlength="120" [(ngModel)]="f.nombre" name="nombre" placeholder="Ej: Celular">
            <div class="mt-1.5 flex flex-wrap gap-1">
              @for (s of sugerencias; track s) {
                <button type="button" class="toque rounded-full border px-2.5 py-0.5 text-xs transition"
                        [class]="f.nombre === s ? 'border-marca-500 bg-marca-600 text-white' : 'border-slate-300 text-slate-600 hover:bg-slate-100'"
                        (click)="f.nombre = s">{{ s }}</button>
              }
            </div>
          </div>
          <div>
            <label class="etiqueta" for="obj-desc">Descripción <span class="font-normal text-slate-400">(color, marca, señas)</span></label>
            <input id="obj-desc" class="campo" maxlength="500" [(ngModel)]="f.descripcion" name="descripcion" placeholder="Ej: Samsung negro con funda azul">
          </div>
          <div>
            <span id="op-laboratorio" class="etiqueta">Laboratorio donde se encontró *</span>
            <div role="group" aria-labelledby="op-laboratorio" class="flex flex-wrap gap-1.5">
              @for (lab of catalogos.laboratorios(); track lab.id) {
                <button type="button" class="toque rounded-lg border-2 px-3 py-1 text-sm font-semibold transition"
                        [class]="f.ambienteId === lab.id ? 'border-marca-500 bg-marca-50 text-marca-700' : 'border-slate-200 hover:border-slate-300'"
                        [style.border-left]="'5px solid ' + lab.color" (click)="f.ambienteId = lab.id">{{ lab.codigo }}</button>
              }
            </div>
          </div>
          <div>
            <label class="etiqueta" for="obj-fecha">Fecha y hora *</label>
            <input id="obj-fecha" type="datetime-local" class="campo !w-60" [(ngModel)]="f.fechaHora" name="fechaHora" [max]="ahora()">
          </div>
          <div>
            <span id="op-foto-objeto" class="etiqueta">Foto del objeto *</span>
            <div role="group" aria-labelledby="op-foto-objeto" class="flex items-center gap-3 rounded-lg border-2 border-dashed border-borde-fuerte p-3">
              @if (f.vista) {
                <img [src]="f.vista" alt="Vista previa" class="h-20 w-20 shrink-0 rounded-md object-cover">
              } @else {
                <span class="flex h-20 w-20 shrink-0 items-center justify-center rounded-md bg-superficie-3 text-texto-3"><app-icono nombre="camara" [tamano]="26" /></span>
              }
              <div class="min-w-0 flex-1">
                <p class="mb-2 text-sm text-texto-2">{{ f.vista ? 'Elige otra si quieres cambiarla' : 'Saca una foto o elígela de la galería' }}</p>
                <div class="flex flex-wrap gap-2">
                  <label class="btn-secundario btn-sm cursor-pointer">
                    <app-icono nombre="camara" [tamano]="15" /> Tomar foto
                    <input type="file" accept="image/*" capture="environment" class="sr-only" (change)="elegirFoto($event, 'registro')">
                  </label>
                  <label class="btn-secundario btn-sm cursor-pointer">
                    <app-icono nombre="galeria" [tamano]="15" /> Galería
                    <input type="file" accept="image/*" class="sr-only" (change)="elegirFoto($event, 'registro')">
                  </label>
                </div>
              </div>
            </div>
          </div>
        </form>
      }
      <ng-container pie>
        <button class="btn-secundario" (click)="registro.set(null)">Cancelar</button>
        <button class="btn-primario" type="submit" form="form-objeto" [disabled]="guardando()">{{ guardando() ? 'Subiendo…' : 'Registrar' }}</button>
      </ng-container>
    </app-modal>

    <!-- ENTREGAR -->
    <app-modal [abierto]="!!entrega()" [titulo]="'Entregar: ' + (entrega()?.objeto?.nombre ?? '')" ancho="md" (cerrar)="entrega.set(null)">
      @if (entrega(); as f) {
        <form class="space-y-3" id="form-entrega" (ngSubmit)="guardarEntrega()">
          <div class="grid gap-3 sm:grid-cols-2">
            <div>
              <label class="etiqueta" for="ent-nombre">Entregado a *</label>
              <input id="ent-nombre" class="campo" maxlength="120" [(ngModel)]="f.entregadoA" name="entregadoA" placeholder="Nombre y apellido">
            </div>
            <div>
              <label class="etiqueta" for="ent-ci">CI / carnet <span class="font-normal text-slate-400">(opcional)</span></label>
              <input id="ent-ci" class="campo" maxlength="30" [(ngModel)]="f.documento" name="documento" placeholder="Ej: 1234567">
            </div>
          </div>
          <div>
            <label class="etiqueta" for="ent-obs">Observación</label>
            <input id="ent-obs" class="campo" maxlength="300" [(ngModel)]="f.observacion" name="observacion" placeholder="Ej: describió el fondo de pantalla">
          </div>
          <div>
            <span id="op-foto-entrega" class="etiqueta">Foto de la entrega *</span>
            <div role="group" aria-labelledby="op-foto-entrega" class="flex items-center gap-3 rounded-lg border-2 border-dashed border-borde-fuerte p-3">
              @if (f.vista) {
                <img [src]="f.vista" alt="Vista previa" class="h-20 w-20 shrink-0 rounded-md object-cover">
              } @else {
                <span class="flex h-20 w-20 shrink-0 items-center justify-center rounded-md bg-superficie-3 text-texto-3"><app-icono nombre="camara" [tamano]="26" /></span>
              }
              <div class="min-w-0 flex-1">
                <p class="mb-2 text-sm text-texto-2">{{ f.vista ? 'Elige otra si quieres cambiarla' : 'Foto de la persona recibiendo el objeto' }}</p>
                <div class="flex flex-wrap gap-2">
                  <label class="btn-secundario btn-sm cursor-pointer">
                    <app-icono nombre="camara" [tamano]="15" /> Tomar foto
                    <input type="file" accept="image/*" capture="environment" class="sr-only" (change)="elegirFoto($event, 'entrega')">
                  </label>
                  <label class="btn-secundario btn-sm cursor-pointer">
                    <app-icono nombre="galeria" [tamano]="15" /> Galería
                    <input type="file" accept="image/*" class="sr-only" (change)="elegirFoto($event, 'entrega')">
                  </label>
                </div>
              </div>
            </div>
          </div>
          <p class="text-xs text-slate-500">La fecha, la hora y quién entrega se guardan solos.</p>
        </form>
      }
      <ng-container pie>
        <button class="btn-secundario" (click)="entrega.set(null)">Cancelar</button>
        <button class="btn-primario" type="submit" form="form-entrega" [disabled]="guardando()">{{ guardando() ? 'Subiendo…' : 'Confirmar entrega' }}</button>
      </ng-container>
    </app-modal>

    <!-- FOTO GRANDE -->
    <app-modal [abierto]="!!fotoGrande()" [titulo]="fotoGrande()?.titulo ?? ''" ancho="lg" [cerrarConFondo]="true" (cerrar)="fotoGrande.set(null)">
      @if (fotoGrande(); as f) {
        <img [src]="f.url" [alt]="f.titulo" class="mx-auto max-h-[70vh] rounded-lg object-contain">
      }
    </app-modal>
  `,
})
export class ObjetosPerdidosComponent implements OnInit, OnDestroy {
  private readonly confirmacion = inject(ConfirmacionService);
  protected readonly auth = inject(AuthService);
  private readonly permisos = inject(PermisosService);
  /** Register and hand over objects: operation and objetos_perdidos editar */
  protected readonly puedeRegistrar = computed(() => this.auth.puedeOperar() && this.permisos.puedeEditar('objetos_perdidos'));
  protected readonly puedeBorrar = computed(() => this.auth.puedeGestionarAuxiliares() && this.permisos.puedeEditar('objetos_perdidos'));
  /** Card actions: "Entregar" only while in custody; "Eliminar" for admin/encargado */
  protected readonly accionesCustodia = computed<AccionFila[]>(() => [
    { clave: 'entregar', texto: 'Entregar', icono: 'entregar', oculta: !this.puedeRegistrar() },
    { clave: 'eliminar', texto: 'Eliminar', icono: 'eliminar', peligro: true, oculta: !this.puedeBorrar() },
  ]);
  protected readonly accionesOtras = computed<AccionFila[]>(() => [
    { clave: 'eliminar', texto: 'Eliminar', icono: 'eliminar', peligro: true, oculta: !this.puedeBorrar() },
  ]);
  protected readonly filtrosBarra = computed<FiltroBarra[]>(() => [
    { clave: 'laboratorio', etiqueta: 'Laboratorio', valor: this.filtroLab(),
      opciones: this.catalogos.laboratorios().map((l) => ({ valor: l.id, texto: l.codigo })) },
  ]);
  protected readonly catalogos = inject(CatalogosService);
  private readonly api = inject(ApiService);
  private readonly notificaciones = inject(NotificacionesService);

  protected readonly sugerencias = SUGERENCIAS;
  protected readonly filtros: { valor: EstadoObjetoVisible | null; texto: string }[] = [
    { valor: 'en_custodia', texto: 'En custodia' }, { valor: 'vencido', texto: `Vencidos +${DIAS_CUSTODIA} días` },
    { valor: 'entregado', texto: 'Entregados' }, { valor: null, texto: 'Todos' },
  ];

  protected readonly objetos = signal<ObjetoPerdido[]>([]);
  /** URLs locales (blob) de las fotos ya descargadas (ruta -> url) */
  protected readonly urls = signal<Map<string, string>>(new Map());
  protected readonly cargando = signal(false);
  protected readonly guardando = signal(false);
  protected readonly filtroEstado = signal<EstadoObjetoVisible | null>('en_custodia');
  protected readonly filtroLab = signal<number | null>(null);
  /** `?lab=<ambiente id>` (e.g. from the lab board), bound by the router */
  readonly lab = input<string>();
  protected readonly busqueda = signal('');
  protected readonly registro = signal<FormRegistro | null>(null);
  protected readonly entrega = signal<FormEntrega | null>(null);
  protected readonly fotoGrande = signal<{ url: string; titulo: string } | null>(null);

  /** Today in La Paz, taken when the list loads (the "vencido" rule counts calendar days) */
  private readonly hoy = signal(fechaActual(environment.zonaHoraria));
  /** Visible state of each object (stored state plus the computed "vencido") */
  protected readonly tituloVencido = `Más de ${DIAS_CUSTODIA} días en custodia; aún se puede entregar`;
  private readonly estados = computed(() =>
    new Map(this.objetos().map((o) => [o.id, estadoVisible(o, this.hoy(), environment.zonaHoraria)])));

  protected readonly filtrados = computed(() => {
    const texto = normalizar(this.busqueda().trim());
    return this.objetos().filter((o) =>
      (!this.filtroEstado() || this.estadoDe(o) === this.filtroEstado()) &&
      (!this.filtroLab() || o.ambiente_id === this.filtroLab()) &&
      (!texto || normalizar(`${o.nombre} ${o.descripcion ?? ''} ${o.entregado_a ?? ''}`).includes(texto)));
  });

  ngOnInit(): void {
    const lab = Number(this.lab());
    if (lab) this.filtroLab.set(lab);
    void this.cargar();
  }

  ngOnDestroy(): void {
    for (const url of this.urls().values()) URL.revokeObjectURL(url);
  }

  protected cuenta(estado: EstadoObjetoVisible | null): number {
    return this.objetos().filter((o) => !estado || this.estadoDe(o) === estado).length;
  }

  protected estadoDe(o: ObjetoPerdido): EstadoObjetoVisible {
    return this.estados().get(o.id) ?? o.estado;
  }

  /** "AAAA-MM-DDTHH:mm" de ahora en La Paz (para el campo fecha y hora) */
  protected ahora(): string {
    return `${fechaActual(environment.zonaHoraria)}T${horaActual(environment.zonaHoraria)}`;
  }

  private async cargar(): Promise<void> {
    this.cargando.set(true);
    await this.limpiarFotosViejas().catch((e) => console.error(e));
    try {
      const lista = await this.api.get<ObjetoPerdido[]>('/objetos-perdidos', { limite: 300 });
      this.hoy.set(fechaActual(environment.zonaHoraria));
      this.objetos.set(lista);
      await this.descargarFotos(lista);
    } catch (e) {
      this.notificaciones.error(e, 'No se cargaron los objetos');
    } finally {
      this.cargando.set(false);
    }
  }

  /** Borra las fotos de más de 9 meses (el registro se queda); si falla, se reintenta la próxima vez */
  private async limpiarFotosViejas(): Promise<void> {
    // The API clears the photos in the DB and deletes their files
    await this.api.post('/objetos-perdidos/fotos/limpiar');
  }

  /**
   * Descarga (con el token de la sesión, un <img src> no puede mandarlo) las
   * fotos que aún no tienen URL local y libera las de fotos que ya no están.
   * Una foto que no baja simplemente no se muestra.
   */
  private async descargarFotos(lista: ObjetoPerdido[]): Promise<void> {
    const pedidas = lista.flatMap((o) => [
      { ruta: o.foto_path, url: `/objetos-perdidos/${o.id}/fotos/objeto` },
      { ruta: o.foto_entrega_path, url: `/objetos-perdidos/${o.id}/fotos/entrega` },
    ]).filter((p): p is { ruta: string; url: string } => !!p.ruta);
    const vigentes = new Set(pedidas.map((p) => p.ruta));
    const mapa = new Map(this.urls());
    for (const [ruta, url] of mapa) {
      if (!vigentes.has(ruta)) {
        URL.revokeObjectURL(url);
        mapa.delete(ruta);
      }
    }
    const faltan = pedidas.filter((p) => !mapa.has(p.ruta));
    const descargar = async (): Promise<void> => {
      for (let p = faltan.shift(); p; p = faltan.shift()) {
        try {
          mapa.set(p.ruta, URL.createObjectURL(await this.api.getBlob(p.url)));
        } catch {
          /* sin foto: no se muestra */
        }
      }
    };
    await Promise.all(Array.from({ length: DESCARGAS_SIMULTANEAS }, descargar));
    this.urls.set(mapa);
  }

  protected verFoto(ruta: string | null, titulo: string): void {
    const url = ruta ? this.urls().get(ruta) : undefined;
    if (url) this.fotoGrande.set({ url, titulo });
  }

  protected limpiarFiltros(): void {
    this.busqueda.set('');
    this.filtroEstado.set(null);
    this.filtroLab.set(null);
  }

  protected nuevo(): void {
    this.registro.set({ nombre: '', descripcion: '', ambienteId: null, fechaHora: this.ahora(), foto: null, vista: null });
  }

  protected abrirEntrega(o: ObjetoPerdido): void {
    this.entrega.set({ objeto: o, entregadoA: '', documento: '', observacion: '', foto: null, vista: null });
  }

  protected elegirFoto(evento: Event, destino: 'registro' | 'entrega'): void {
    const archivo = (evento.target as HTMLInputElement).files?.[0] ?? null;
    if (!archivo) return;
    if (!archivo.type.startsWith('image/')) {
      this.notificaciones.aviso('Elige una imagen.');
      return;
    }
    const vista = URL.createObjectURL(archivo);
    if (destino === 'registro') this.registro.update((f) => (f ? { ...f, foto: archivo, vista } : f));
    else this.entrega.update((f) => (f ? { ...f, foto: archivo, vista } : f));
  }

  /** Formulario multipart con la foto comprimida (la API guarda la foto y la fila juntas) */
  private async formularioConFoto(archivo: File, campos: Record<string, string | number | null>): Promise<FormData> {
    const blob = await comprimirFoto(archivo);
    const form = new FormData();
    for (const [k, v] of Object.entries(campos)) if (v !== null && v !== '') form.append(k, String(v));
    form.append('foto', new File([blob], 'foto.jpg', { type: 'image/jpeg' }));
    return form;
  }

  protected async guardarRegistro(): Promise<void> {
    const f = this.registro();
    if (!f) return;
    if (f.nombre.trim().length < 2) return this.notificaciones.aviso('Escribe qué objeto se encontró.');
    if (!f.ambienteId) return this.notificaciones.aviso('Elige el laboratorio donde se encontró.');
    if (!f.fechaHora) return this.notificaciones.aviso('Indica la fecha y hora.');
    if (!f.foto) return this.notificaciones.aviso('Toma o elige la foto del objeto.');
    this.guardando.set(true);
    try {
      await this.api.postForm('/objetos-perdidos', await this.formularioConFoto(f.foto, {
        nombre: f.nombre.trim(), descripcion: f.descripcion.trim() || null, ambiente_id: f.ambienteId,
        encontrado_en: `${f.fechaHora}:00${DESFASE_LA_PAZ}`,
      }));
      this.notificaciones.exito('Objeto registrado.');
      this.registro.set(null);
      this.filtroEstado.set('en_custodia');
      await this.cargar();
    } catch (e) {
      this.notificaciones.error(e, 'No se registró');
    } finally {
      this.guardando.set(false);
    }
  }

  protected async guardarEntrega(): Promise<void> {
    const f = this.entrega();
    if (!f) return;
    if (f.entregadoA.trim().length < 3) return this.notificaciones.aviso('Escribe a quién se entrega.');
    if (!f.foto) return this.notificaciones.aviso('Toma la foto de la entrega.');
    this.guardando.set(true);
    try {
      await this.api.postForm(`/objetos-perdidos/${f.objeto.id}/entrega`, await this.formularioConFoto(f.foto, {
        entregado_a: f.entregadoA.trim(), entregado_documento: f.documento.trim() || null,
        observacion_entrega: f.observacion.trim() || null,
      }));
      this.notificaciones.exito(`${f.objeto.nombre}: entregado.`);
      this.entrega.set(null);
      await this.cargar();
    } catch (e) {
      this.notificaciones.error(e, 'No se registró la entrega');
    } finally {
      this.guardando.set(false);
    }
  }

  protected async eliminar(o: ObjetoPerdido): Promise<void> {
    if (!(await this.confirmacion.pedir({ titulo: '¿Eliminar este objeto perdido?', mensaje: `Se borra el registro de "${o.nombre}" con sus fotos.`, aceptar: 'Sí, eliminar el registro' }))) return;
    try {
      // The API deletes the record and its photo files
      await this.api.delete(`/objetos-perdidos/${o.id}`);
      this.notificaciones.exito('Eliminado.');
      await this.cargar();
    } catch (e) {
      this.notificaciones.error(e);
    }
  }
}
