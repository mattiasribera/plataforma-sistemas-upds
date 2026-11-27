import { Component, computed, DestroyRef, effect, inject, input, OnInit, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { EsqueletoComponent } from '../../compartido/esqueleto.component';
import { faseCarga } from '../../compartido/estado-carga';
import { EstadoErrorComponent } from '../../compartido/estado-error.component';
import { EstadoVacioComponent } from '../../compartido/estado-vacio.component';
import { senalDiferida } from '../../compartido/filtros.component';
import { AccionFila } from '../../compartido/acciones-fila';
import { AccionesFilaComponent } from '../../compartido/acciones-fila.component';
import { FiltroBarra, InterruptorBarra } from '../../compartido/barra-filtros';
import { BarraFiltrosComponent } from '../../compartido/barra-filtros.component';
import { IconoComponent } from '../../compartido/icono.component';
import { ModalComponent } from '../../compartido/modal.component';
import { PageHeaderComponent } from '../../compartido/page-header.component';
import { AuthService } from '../../core/auth.service';
import { PermisosService } from '../../core/permisos.service';
import { ConfirmacionService } from '../../core/confirmacion.service';
import { CATEGORIAS_GUIA, CategoriaGuia, Guia, GuiaDatos, GuiasService } from '../../core/guias.service';
import { NotificacionesService } from '../../core/notificaciones.service';
import { OperacionService } from '../../core/operacion.service';
import { GuiaDetalleComponent } from './guia-detalle.component';
import { BorradorGuia, GuiaFormComponent } from './guia-form.component';

const NOMBRE_CATEGORIA = Object.fromEntries(CATEGORIAS_GUIA.map((c) => [c.valor, c.texto])) as Record<CategoriaGuia, string>;

/**
 * Guías rápidas (container): search by text and category, open a guide (photos
 * included) and, for Jefe and Encargado, write, edit or delete them.
 * `?id=` opens a guide, `?categoria=` presets the filter.
 */
@Component({
  selector: 'app-guias',
  imports: [PageHeaderComponent, BarraFiltrosComponent, AccionesFilaComponent, EstadoVacioComponent, EsqueletoComponent, EstadoErrorComponent, IconoComponent, ModalComponent,
    GuiaDetalleComponent, GuiaFormComponent],
  template: `
    <app-page-header titulo="Guías rápidas" [descripcion]="descripcion()"
                     [accion]="puedeEditar() ? 'Nueva guía' : ''" (accionar)="nueva()" />

    <app-barra-filtros etiqueta="Filtros de guías" placeholder="Buscar, por ejemplo: proyector, no enciende" [(busqueda)]="busqueda"
                       [filtros]="filtrosBarra()" [interruptores]="interruptores()"
                       (elegir)="categoria.set($any($event.valor))" (alternar)="inactivas.set(!inactivas())" (limpiar)="limpiar()" />

    <div>
      @if (fase() === 'cargando') {
        <app-esqueleto forma="filas" [cantidad]="5" etiqueta="Cargando guías…" />
      } @else if (fase() === 'error') {
        <app-estado-error titulo="No se pudieron cargar las guías" [mensaje]="error()" [ocupado]="cargando()" (reintentar)="cargar()" />
      } @else if (guias().length) {
        <ul class="superficie-lista divide-y divide-borde" aria-label="Guías">
          @for (g of guias(); track g.id) {
            <li class="fila flex flex-wrap items-center gap-x-4 gap-y-2 py-3 first:pt-4 sm:flex-nowrap">
              <div class="min-w-0 flex-1">
                <button type="button" class="toque text-left font-semibold text-texto hover:text-acento-texto hover:underline" (click)="abrir(g)">{{ g.titulo }}</button>
                <p class="line-clamp-2 text-sm text-texto-2">{{ g.problema }}</p>
                <p class="mt-1 flex flex-wrap items-center gap-1.5">
                  <span class="chip bg-acento-suave text-acento-texto">{{ nombreCategoria[g.categoria] }}</span>
                  <span class="text-xs text-texto-3">{{ g.pasos.length }} pasos@if (g.fotos.length) { · {{ g.fotos.length }} fotos }</span>
                  @if (!g.activo) { <span class="chip bg-superficie-3 text-texto-2">Inactiva</span> }
                </p>
              </div>
              <app-acciones-fila [acciones]="puedeEditar() ? accionesEditor : accionesLectura" [nombre]="g.titulo" (elegir)="accion($event, g)" />
            </li>
          }
        </ul>
      } @else {
        @if (cuentaFiltros()) {
          <app-estado-vacio class="tarjeta" variante="sin-resultados" titulo="Ninguna guía coincide con la búsqueda"
                            accion="Limpiar filtros" (accionar)="limpiar()" />
        } @else {
          <app-estado-vacio class="tarjeta" icono="guia" titulo="Aún no hay guías"
                            [descripcion]="puedeEditar() ? 'Escribe la primera con los pasos para un problema frecuente.' : 'El encargado las irá agregando.'"
                            [accion]="puedeEditar() ? 'Nueva guía' : ''" (accionar)="nueva()" />
        }
      }
    </div>

    <!-- Guide -->
    <app-modal [abierto]="!!abierta()" [titulo]="abierta()?.titulo ?? ''" ancho="lg" [cerrarConFondo]="true" (cerrar)="cerrarGuia()">
      @if (abierta(); as g) { <app-guia-detalle [guia]="g" [fotos]="fotos()" /> }
      <ng-container pie>
        @if (puedeEditar() && abierta(); as g) {
          <button class="btn-fantasma min-h-11 text-red-700" (click)="eliminar(g)"><app-icono nombre="eliminar" [tamano]="16" /> Eliminar</button>
          <button class="btn-secundario min-h-11" (click)="editar(g)"><app-icono nombre="editar" [tamano]="16" /> Editar</button>
        }
        <button class="btn-primario min-h-11" (click)="cerrarGuia()">Listo</button>
      </ng-container>
    </app-modal>

    <!-- Form -->
    <app-modal [abierto]="!!borrador()" [titulo]="borrador()?.id ? 'Editar guía' : 'Nueva guía'" ancho="lg" (cerrar)="borrador.set(null)">
      @if (borrador(); as b) {
        <app-guia-form [borrador]="b" (borradorChange)="borrador.set($event)" [guardando]="guardando()" [fallas]="operacion.fallas()" (guardar)="guardar()" />
        @if (b.id !== null) {
          <section class="mt-4 border-t border-slate-200 pt-3" aria-label="Fotos de la guía">
            <p class="etiqueta">Fotos ({{ fotosEdicion().length }}/6)</p>
            <div class="flex flex-wrap gap-2">
              @for (f of fotosEdicion(); track f.id) {
                <div class="relative h-20 w-20 overflow-hidden rounded-md bg-slate-100">
                  <img [src]="f.url" alt="Foto de la guía" class="h-full w-full object-cover">
                  <button type="button" class="absolute top-0.5 right-0.5 flex h-11 w-11 items-start justify-end p-1 text-white"
                          (click)="quitarFoto(b.id!, f.id)" aria-label="Quitar foto" title="Quitar foto">
                    <span class="rounded-full bg-black/60 p-0.5"><app-icono nombre="cerrar" [tamano]="14" /></span>
                  </button>
                </div>
              }
              @if (fotosEdicion().length < 6) {
                <label class="flex h-20 w-20 cursor-pointer flex-col items-center justify-center rounded-md border-2 border-dashed border-slate-300 text-xs text-slate-600 hover:bg-slate-50">
                  <app-icono nombre="camara" [tamano]="20" /> Agregar
                  <input type="file" accept="image/jpeg,image/png,image/webp" class="sr-only" (change)="subirFoto(b.id!, $event)">
                </label>
              }
            </div>
          </section>
        } @else {
          <p class="mt-3 text-xs text-slate-600">Podrás agregar fotos después de guardar la guía.</p>
        }
      }
      <ng-container pie>
        <button class="btn-secundario min-h-11" (click)="borrador.set(null)">Cancelar</button>
        <button class="btn-primario min-h-11" type="submit" form="form-guia" [disabled]="guardando()">{{ guardando() ? 'Guardando…' : 'Guardar' }}</button>
      </ng-container>
    </app-modal>
  `,
})
export class GuiasComponent implements OnInit {
  private readonly servicio = inject(GuiasService);
  private readonly auth = inject(AuthService);
  private readonly permisos = inject(PermisosService);
  private readonly notificaciones = inject(NotificacionesService);
  private readonly confirmacion = inject(ConfirmacionService);
  private readonly router = inject(Router);
  protected readonly operacion = inject(OperacionService);

  /** `?id=<guía>` opens it; `?categoria=` presets the filter (bound by the router) */
  readonly id = input<string>();
  readonly categoriaInicial = input<string>(undefined, { alias: 'categoria' });

  protected readonly categorias = CATEGORIAS_GUIA;
  protected readonly nombreCategoria = NOMBRE_CATEGORIA;
  protected readonly puedeEditar = computed(() => this.permisos.puedeEditar('guias'));

  protected readonly busqueda = signal('');
  private readonly busquedaDiferida = senalDiferida(this.busqueda);
  protected readonly categoria = signal<CategoriaGuia | null>(null);
  protected readonly inactivas = signal(false);
  protected readonly filtrosBarra = computed<FiltroBarra[]>(() => [
    { clave: 'categoria', etiqueta: 'Categoría', valor: this.categoria(), textoTodos: 'Todas',
      opciones: this.categorias.map((c) => ({ valor: c.valor, texto: c.texto })) },
  ]);
  /** Inactive guides only exist for editors */
  protected readonly interruptores = computed<InterruptorBarra[]>(() =>
    this.puedeEditar() ? [{ clave: 'inactivas', etiqueta: 'Inactivas', activo: this.inactivas(), chip: 'Con inactivas' }] : []);
  protected readonly accionesLectura: AccionFila[] = [{ clave: 'abrir', texto: 'Abrir', icono: 'ver' }];
  protected readonly accionesEditor: AccionFila[] = [
    ...this.accionesLectura,
    { clave: 'editar', texto: 'Editar', icono: 'editar' },
    { clave: 'eliminar', texto: 'Eliminar', icono: 'eliminar', peligro: true },
  ];

  protected readonly guias = signal<Guia[]>([]);
  protected readonly cargando = signal(false);
  protected readonly error = signal('');
  /** Loading -> error -> empty -> list (estado-carga.ts) */
  protected readonly fase = computed(() => faseCarga({ cargando: this.cargando(), error: this.error(), vacio: !this.guias().length }));
  protected readonly abierta = signal<Guia | null>(null);
  protected readonly fotos = signal<string[]>([]);
  protected readonly borrador = signal<BorradorGuia | null>(null);
  protected readonly guardando = signal(false);
  protected readonly fotosEdicion = signal<{ id: number; url: string }[]>([]);

  protected readonly cuentaFiltros = computed(() => (this.busqueda().trim() ? 1 : 0) + (this.categoria() ? 1 : 0) + (this.inactivas() ? 1 : 0));
  protected readonly descripcion = computed(() => `Pasos para resolver problemas frecuentes · ${this.guias().length} guías`);

  constructor() {
    // Reload when a filter changes (text debounced)
    effect(() => {
      this.busquedaDiferida();
      this.categoria();
      this.inactivas();
      untracked(() => void this.cargar());
    });
    inject(DestroyRef).onDestroy(() => {
      this.soltar(this.fotos());
      this.soltar(this.fotosEdicion().map((f) => f.url));
    });
  }

  ngOnInit(): void {
    const categoria = this.categoriaInicial();
    if (CATEGORIAS_GUIA.some((c) => c.valor === categoria)) this.categoria.set(categoria as CategoriaGuia);
    const id = Number(this.id());
    if (id) {
      this.servicio.ver(id).then((g) => this.abrir(g)).catch((e) => this.notificaciones.error(e, 'No se encontró la guía'));
    }
  }

  protected async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      this.guias.set(await this.servicio.listar({ q: this.busquedaDiferida(), categoria: this.categoria(), activas: !this.inactivas() }));
      this.error.set('');
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : String(e));
    } finally {
      this.cargando.set(false);
    }
  }

  protected accion(clave: string, g: Guia): void {
    if (clave === 'abrir') void this.abrir(g);
    else if (clave === 'editar') void this.editar(g);
    else if (clave === 'eliminar') void this.eliminar(g);
  }

  protected limpiar(): void {
    this.busqueda.set('');
    this.categoria.set(null);
    this.inactivas.set(false);
  }

  protected async abrir(g: Guia): Promise<void> {
    this.cerrarGuia();
    this.abierta.set(g);
    const urls = await Promise.all(g.fotos.map((f) => this.servicio.urlFoto(g.id, f.id).catch(() => null)));
    if (this.abierta()?.id === g.id) this.fotos.set(urls.filter((u): u is string => !!u));
    else this.soltar(urls.filter((u): u is string => !!u));
  }

  protected cerrarGuia(): void {
    this.abierta.set(null);
    this.soltar(this.fotos());
    this.fotos.set([]);
    if (this.id()) void this.router.navigate([], { queryParams: { id: null }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  protected nueva(): void {
    this.borrador.set({ id: null, titulo: '', problema: '', categoria: this.categoria() ?? 'correctivo', pasos: [''], tags: '', activo: true,
      fallas_ids: [], categorias_soporte: [] });
    this.cargarFallas();
  }

  protected async editar(g: Guia): Promise<void> {
    this.cerrarGuia();
    this.borrador.set({ id: g.id, titulo: g.titulo, problema: g.problema, categoria: g.categoria, pasos: [...g.pasos], tags: g.tags.join(', '), activo: g.activo,
      fallas_ids: [...(g.fallas_ids ?? [])], categorias_soporte: [...(g.categorias_soporte ?? [])] });
    this.cargarFallas();
    await this.cargarFotosEdicion(g);
  }

  private async cargarFotosEdicion(g: Guia): Promise<void> {
    this.soltar(this.fotosEdicion().map((f) => f.url));
    const fotos = await Promise.all(g.fotos.map(async (f) => ({ id: f.id, url: await this.servicio.urlFoto(g.id, f.id).catch(() => '') })));
    this.fotosEdicion.set(fotos.filter((f) => f.url));
  }

  private datos(b: BorradorGuia): GuiaDatos {
    return {
      titulo: b.titulo.trim(), problema: b.problema.trim(), categoria: b.categoria, activo: b.activo,
      pasos: b.pasos.map((p) => p.trim()).filter(Boolean),
      tags: b.tags.split(',').map((t) => t.trim()).filter(Boolean),
      fallas_ids: b.fallas_ids, categorias_soporte: b.categorias_soporte,
    };
  }

  /** PC fallas catalog for the guide form pickers (loaded once) */
  private cargarFallas(): void {
    if (!this.operacion.fallas().length) {
      this.operacion.cargarFallas().catch((e) => this.notificaciones.error(e, 'No se cargó la lista de fallas'));
    }
  }

  protected async guardar(): Promise<void> {
    const b = this.borrador();
    if (!b) return;
    const datos = this.datos(b);
    if (datos.titulo.length < 3 || datos.problema.length < 3) return this.notificaciones.aviso('Escribe el título y el problema.');
    if (!datos.pasos.length) return this.notificaciones.aviso('Escribe al menos un paso.');
    this.guardando.set(true);
    try {
      const guardada = b.id === null ? await this.servicio.crear(datos) : await this.servicio.actualizar(b.id, datos);
      this.notificaciones.exito(b.id === null ? 'Guía creada: ya puedes agregarle fotos.' : 'Guía guardada.');
      // A new guide stays open so photos can be added
      if (b.id === null) this.borrador.set({ ...b, id: guardada.id });
      else this.borrador.set(null);
      await this.cargar();
    } catch (e) {
      this.notificaciones.error(e, 'No se guardó la guía');
    } finally {
      this.guardando.set(false);
    }
  }

  protected async subirFoto(guiaId: number, evento: Event): Promise<void> {
    const entrada = evento.target as HTMLInputElement;
    const archivo = entrada.files?.[0];
    entrada.value = '';
    if (!archivo) return;
    try {
      const g = await this.servicio.subirFoto(guiaId, archivo);
      await this.cargarFotosEdicion(g);
      await this.cargar();
    } catch (e) {
      this.notificaciones.error(e, 'No se subió la foto');
    }
  }

  protected async quitarFoto(guiaId: number, fotoId: number): Promise<void> {
    try {
      await this.servicio.eliminarFoto(guiaId, fotoId);
      const quitada = this.fotosEdicion().find((f) => f.id === fotoId);
      if (quitada) URL.revokeObjectURL(quitada.url);
      this.fotosEdicion.update((l) => l.filter((f) => f.id !== fotoId));
      await this.cargar();
    } catch (e) {
      this.notificaciones.error(e, 'No se quitó la foto');
    }
  }

  protected async eliminar(g: Guia): Promise<void> {
    const ok = await this.confirmacion.pedir({ titulo: 'Eliminar guía', mensaje: `"${g.titulo}" y sus fotos se eliminan.` });
    if (!ok) return;
    try {
      await this.servicio.eliminar(g.id);
      this.cerrarGuia();
      this.notificaciones.exito('Guía eliminada.');
      await this.cargar();
    } catch (e) {
      this.notificaciones.error(e, 'No se eliminó la guía');
    }
  }

  private soltar(urls: string[]): void {
    urls.forEach((u) => URL.revokeObjectURL(u));
  }
}
