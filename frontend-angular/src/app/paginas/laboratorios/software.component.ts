import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { EstadoErrorComponent } from '../../compartido/estado-error.component';
import { IconoComponent } from '../../compartido/icono.component';
import { BarraFiltrosComponent } from '../../compartido/barra-filtros.component';
import { FiltroBarra, ValorFiltro } from '../../compartido/barra-filtros';
import { filtrarSoftware, LICENCIAS, TIPOS_SOFTWARE } from './software-filtros';
import { ModalComponent } from '../../compartido/modal.component';
import { AuthService } from '../../core/auth.service';
import { PermisosService } from '../../core/permisos.service';
import { CatalogosService } from '../../core/catalogos.service';
import { LicenciaSoftware, PlantillaAtencion, PlantillaNueva, Software, SoftwareNuevo, TipoSoftware } from '../../core/modelos';
import { NotificacionesService } from '../../core/notificaciones.service';
import { SoftwareService } from '../../core/software.service';
import { PlantillaFormComponent } from './plantilla-form.component';
import { PlantillasListaComponent } from './plantillas-lista.component';
import { SoftwareCatalogoComponent } from './software-catalogo.component';
import { SoftwareFormComponent } from './software-form.component';
import { CeldaSoftware, SoftwarePorLabComponent } from './software-por-lab.component';
import { ConfirmacionService } from '../../core/confirmacion.service';

type PestanaSoftware = 'lab' | 'catalogo' | 'plantillas';

/**
 * Software of the labs (container), ported from Django `auxiliares/software/`, in three tabs:
 * "Por laboratorio" (one lab at a time, its software by categoria; `?lab=` opens that lab),
 * the catalogue (with the labs each program is in) and the attention templates (which prefill
 * the lab attention form). Everyone with access reads it; the Jefe and the Encargado edit
 * (Django `_gestiona_equipo`, API fn_puede_gestionar_auxiliares). Box changes are a local draft
 * kept across labs and saved per lab with "Guardar", which replaces each changed lab's whole
 * list (Django "Guardar en este lab"); leaving a lab with no software asks first.
 */
@Component({
  selector: 'app-software',
  imports: [
    BarraFiltrosComponent, EstadoErrorComponent, IconoComponent, ModalComponent, PlantillaFormComponent, PlantillasListaComponent, SoftwareCatalogoComponent, SoftwareFormComponent,
    SoftwarePorLabComponent,
  ],
  template: `
    <header class="mb-3">
      <h1 class="text-2xl font-bold">Software de laboratorios</h1>
      <p class="mt-0.5 hidden text-sm text-texto-2 md:block">Qué programas tiene cada laboratorio, el catálogo con su licencia y las plantillas de atención. El estado en cada PC se marca desde el croquis del laboratorio.</p>
    </header>

    <div class="mb-4 flex w-full rounded-full bg-superficie-3 p-0.5 text-[13px] font-semibold md:inline-flex md:w-auto" role="group" aria-label="Sección">
      @for (t of pestanas(); track t.valor) {
        <button type="button" class="min-h-10 flex-1 rounded-full px-3 transition-colors motion-reduce:transition-none md:flex-none md:px-4" [attr.aria-pressed]="pestana() === t.valor"
                [class]="pestana() === t.valor ? 'bg-superficie text-texto shadow-sombra-1' : 'text-texto-2 hover:text-texto'" (click)="pestana.set(t.valor)">
          {{ t.texto }}@if (t.cuenta !== null) { <span class="ml-1 font-mono text-[11.5px] font-medium text-texto-3">{{ t.cuenta }}</span> }
        </button>
      }
    </div>

    @switch (pestana()) {
      @case ('lab') {
        @if (error() && !software().length) {
          <app-estado-error titulo="No se pudo cargar el software" [mensaje]="error()" [ocupado]="cargando()" (reintentar)="cargar()" />
        } @else if (cargando() && !software().length) {
          <div class="grid gap-3" role="status" aria-label="Cargando el software">
            @for (i of [1, 2, 3, 4]; track i) { <span class="h-24 animate-pulse rounded-tarjeta bg-superficie-3"></span> }
          </div>
        } @else {
          <app-software-por-lab [software]="filasPorLab()" [laboratorios]="catalogos.laboratorios()" [instalado]="borrador()" [guardado]="guardado()"
                                [labId]="labActual()" [cambiados]="cambiados()" [puedeEditar]="puedeEditar()"
                                (elegir)="labElegido.set($event)" (alternar)="alternar($event)" (copiarDe)="copiar($event)" />
          <label class="mt-3 flex min-h-10 items-center gap-2 text-sm text-texto-2">
            <input type="checkbox" class="h-4 w-4 accent-acento" [checked]="verInactivos()" (change)="verInactivos.set(!verInactivos())"> Mostrar programas inactivos
          </label>
        }
        @if (puedeEditar() && cambiados().size) {
          <!-- Unsaved changes: always at hand at the bottom while scrolling -->
          <div class="sticky bottom-0 z-20 -mx-4 mt-3 flex flex-wrap items-center gap-2 border-t border-borde bg-superficie px-4 py-2.5 shadow-sombra-3 lg:-mx-6 lg:px-6"
               animate.enter="entra-fundido" role="region" aria-label="Cambios sin guardar">
            <p class="min-w-0 flex-1 text-sm text-texto-2">
              <b class="text-atencion-texto">{{ cambiados().size === 1 ? '1 laboratorio' : cambiados().size + ' laboratorios' }} sin guardar</b>
              <span class="hidden sm:inline"> · {{ codigosCambiados() }}</span>
            </p>
            <button class="btn-secundario min-h-10" (click)="descartar()">Descartar</button>
            <button class="btn-primario min-h-10" [disabled]="guardando()" (click)="guardarMatriz()">
              <app-icono nombre="check" [tamano]="15" /> {{ guardando() ? 'Guardando…' : 'Guardar' }}
            </button>
          </div>
        }
      }
      @case ('catalogo') {
        <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 class="text-lg font-semibold">Catálogo <span class="font-normal text-texto-3">({{ catalogo().length }} de {{ software().length }})</span></h2>
          @if (puedeEditar()) {
            <button class="btn-primario btn-sm" (click)="abrirForm(null)"><app-icono nombre="agregar" [tamano]="15" /> Agregar programa</button>
          }
        </div>
        <app-barra-filtros etiqueta="Filtros del catálogo" placeholder="Buscar por nombre, categoría o uso" [(busqueda)]="busqueda"
                           [filtros]="filtrosCatalogo()" (elegir)="elegirFiltro($event.clave, $event.valor)"
                           (quitar)="elegirFiltro($event, null)" (limpiar)="busqueda.set(''); tipo.set(null); licencia.set(null)" />
        @if (error() && !software().length) {
          <app-estado-error titulo="No se pudo cargar el catálogo" [mensaje]="error()" [ocupado]="cargando()" (reintentar)="cargar()" />
        } @else {
          <app-software-catalogo [software]="catalogo()" [laboratorios]="catalogos.laboratorios()" [puedeEditar]="puedeEditar()"
                                 [cargando]="cargando()" (agregar)="abrirForm(null)"
                                 (editar)="abrirForm($event)" (eliminar)="eliminar($event)" />
        }
      }
      @case ('plantillas') {
        <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="text-lg font-semibold">Plantillas de atención</h2>
            <p class="text-sm text-texto-3">Textos armados que rellenan el formulario de una atención nueva (tipo, descripción, solución y turno).</p>
          </div>
          @if (puedeEditar()) {
            <button class="btn-primario btn-sm" (click)="formPlantilla.set({ editando: null })"><app-icono nombre="agregar" [tamano]="15" /> Nueva plantilla</button>
          }
        </div>
        @if (errorPlantillas() && !plantillas().length) {
          <app-estado-error titulo="No se pudieron cargar las plantillas" [mensaje]="errorPlantillas()" [ocupado]="cargandoPlantillas()"
                            (reintentar)="cargarPlantillas()" />
        } @else {
          <app-plantillas-lista [plantillas]="plantillas()" [puedeEditar]="puedeEditar()"
                                (editar)="formPlantilla.set({ editando: $event })" (eliminar)="eliminarPlantilla($event)" />
        }
      }
    }

    <app-modal [abierto]="!!formPlantilla()" [titulo]="formPlantilla()?.editando ? 'Editar plantilla' : 'Nueva plantilla'" ancho="md" (cerrar)="formPlantilla.set(null)">
      @if (formPlantilla(); as f) {
        <app-plantilla-form idForm="form-plantilla" [inicial]="f.editando" (guardar)="guardarPlantilla($event)" />
      }
      <ng-container pie>
        <button class="btn-secundario" (click)="formPlantilla.set(null)">Cancelar</button>
        <button class="btn-primario" type="submit" form="form-plantilla" [disabled]="guardando()">{{ guardando() ? 'Guardando…' : 'Guardar' }}</button>
      </ng-container>
    </app-modal>

    <app-modal [abierto]="!!formSoftware()" [titulo]="formSoftware()?.editando ? 'Editar programa' : 'Agregar programa'" ancho="md" (cerrar)="formSoftware.set(null)">
      @if (formSoftware(); as f) {
        <app-software-form idForm="form-software" [inicial]="f.editando" (guardar)="guardarSoftware($event)" />
      }
      <ng-container pie>
        <button class="btn-secundario" (click)="formSoftware.set(null)">Cancelar</button>
        <button class="btn-primario" type="submit" form="form-software" [disabled]="guardando()">{{ guardando() ? 'Guardando…' : 'Guardar' }}</button>
      </ng-container>
    </app-modal>
  `,
})
export class SoftwareComponent implements OnInit {
  private readonly confirmacion = inject(ConfirmacionService);
  /** `?lab=<ambiente id>` (from the lab panel), bound by the router */
  readonly lab = input<string>();
  protected readonly labId = computed(() => Number(this.lab()) || null);
  /** Lab picked in the "Por laboratorio" tab; null = the one from `?lab=` (or the first) */
  protected readonly labElegido = signal<number | null>(null);
  protected readonly labActual = computed(() => this.labElegido() ?? this.labId());
  protected readonly pestana = signal<PestanaSoftware>('lab');

  protected readonly auth = inject(AuthService);

  private readonly permisos = inject(PermisosService);
  protected readonly catalogos = inject(CatalogosService);
  private readonly servicio = inject(SoftwareService);
  private readonly notificaciones = inject(NotificacionesService);

  protected readonly puedeEditar = computed(() => this.permisos.puedeEditar('software'));
  protected readonly software = signal<Software[]>([]);
  protected readonly cargando = signal(false);
  /** The catalogue failed to load (shown in place of the data while nothing is loaded) */
  protected readonly error = signal<string | null>(null);
  protected readonly guardando = signal(false);
  protected readonly verInactivos = signal(false);
  /** Catalogue filters */
  protected readonly busqueda = signal('');
  protected readonly tipo = signal<TipoSoftware | null>(null);
  protected readonly licencia = signal<LicenciaSoftware | null>(null);
  protected readonly catalogo = computed(() =>
    filtrarSoftware(this.software(), { texto: this.busqueda(), tipo: this.tipo(), licencia: this.licencia() }));
  protected readonly filtrosCatalogo = computed<FiltroBarra[]>(() => [
    { clave: 'tipo', etiqueta: 'Tipo', opciones: TIPOS_SOFTWARE, valor: this.tipo() },
    { clave: 'licencia', etiqueta: 'Licencia', opciones: LICENCIAS, valor: this.licencia(), textoTodos: 'Todas' },
  ]);
  protected readonly formSoftware = signal<{ editando: Software | null } | null>(null);
  protected readonly plantillas = signal<PlantillaAtencion[]>([]);
  protected readonly errorPlantillas = signal<string | null>(null);
  protected readonly cargandoPlantillas = signal(false);
  protected readonly formPlantilla = signal<{ editando: PlantillaAtencion | null } | null>(null);
  protected readonly pestanas = computed<{ valor: PestanaSoftware; texto: string; cuenta: number | null }[]>(() => [
    { valor: 'lab', texto: 'Por laboratorio', cuenta: null },
    { valor: 'catalogo', texto: 'Catálogo', cuenta: this.software().length },
    { valor: 'plantillas', texto: 'Plantillas', cuenta: this.plantillas().length },
  ]);
  /** Saved state: lab id -> software ids (from the catalogue) */
  protected readonly guardado = computed(() => {
    const mapa = new Map<number, Set<number>>();
    for (const s of this.software()) {
      for (const lab of s.ambientes) mapa.set(lab, new Set([...(mapa.get(lab) ?? []), s.id]));
    }
    return mapa;
  });
  /** Unsaved changes: lab id -> its new full set */
  private readonly cambios = signal(new Map<number, Set<number>>());
  protected readonly borrador = computed(() => new Map([...this.guardado(), ...this.cambios()]));
  protected readonly cambiados = computed(() => new Set(this.cambios().keys()));
  /** Codes of the labs with unsaved changes ("LAB-01, LAB-05") */
  protected readonly codigosCambiados = computed(() =>
    [...this.cambiados()].map((id) => this.catalogos.mapaAmbientes().get(id)?.codigo ?? `#${id}`).join(', '));
  /** Active software, plus inactive ones when asked or still installed somewhere */
  protected readonly filasPorLab = computed(() =>
    this.software().filter((s) => s.activo || this.verInactivos() || s.ambientes.length));

  ngOnInit(): void {
    void this.cargar();
    void this.cargarPlantillas();
  }

  protected async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      this.software.set(await this.servicio.listar());
      this.error.set(null);
    } catch (e) {
      // With the catalogue on screen keep it and toast; with nothing loaded, show the error in its place
      if (this.software().length) this.notificaciones.error(e, 'No se cargó el software');
      else this.error.set(e instanceof Error ? e.message : 'No se pudo cargar la información.');
    } finally {
      this.cargando.set(false);
    }
  }

  protected alternar({ ambienteId, softwareId }: CeldaSoftware): void {
    const actual = new Set(this.borrador().get(ambienteId) ?? []);
    if (!actual.delete(softwareId)) actual.add(softwareId);
    this.ponerBorrador(ambienteId, actual);
  }

  /** "Copiar de otro lab": the destination gets the origin's current list (as a draft, saved with "Guardar") */
  protected async copiar({ destino, origen }: { destino: number; origen: number }): Promise<void> {
    const codigo = (id: number) => this.catalogos.mapaAmbientes().get(id)?.codigo ?? `#${id}`;
    const actuales = this.borrador().get(destino)?.size ?? 0;
    if (actuales && !(await this.confirmacion.pedir({
      titulo: `¿Reemplazar los programas de ${codigo(destino)}?`,
      mensaje: `${codigo(destino)} pasará a tener los mismos programas que ${codigo(origen)}. Sus ${actuales} programas actuales se reemplazan.`,
      consecuencias: ['No se guarda nada hasta que toques «Guardar».'],
      aceptar: 'Sí, copiar', peligro: false,
    }))) return;
    this.ponerBorrador(destino, new Set(this.borrador().get(origen) ?? []));
  }

  /** Sets a lab's draft list; equal to the saved one = no change */
  private ponerBorrador(ambienteId: number, lista: Set<number>): void {
    const original = this.guardado().get(ambienteId) ?? new Set<number>();
    const igual = lista.size === original.size && [...lista].every((id) => original.has(id));
    this.cambios.update((m) => {
      const n = new Map(m);
      if (igual) n.delete(ambienteId);
      else n.set(ambienteId, lista);
      return n;
    });
  }

  protected elegirFiltro(clave: string, valor: ValorFiltro): void {
    if (clave === 'tipo') this.tipo.set((valor as TipoSoftware | null) ?? null);
    if (clave === 'licencia') this.licencia.set((valor as LicenciaSoftware | null) ?? null);
    if (clave === 'q') this.busqueda.set('');
  }

  protected descartar(): void {
    this.cambios.set(new Map());
  }

  protected async guardarMatriz(): Promise<void> {
    const pendientes = [...this.cambios()];
    const vacios = pendientes.filter(([, set]) => !set.size).map(([id]) => this.catalogos.mapaAmbientes().get(id)?.codigo ?? `#${id}`);
    if (vacios.length && !(await this.confirmacion.pedir({ titulo: '¿Dejar laboratorios sin programas?', mensaje: `Vas a dejar sin ningún programa: ${vacios.join(', ')}.`, aceptar: 'Sí, guardar', peligro: false }))) return;
    this.guardando.set(true);
    let guardados = 0;
    try {
      for (const [lab, set] of pendientes) {
        await this.servicio.definirDeLaboratorio(lab, [...set]);
        guardados++;
        this.cambios.update((m) => {
          const n = new Map(m);
          n.delete(lab);
          return n;
        });
      }
      this.notificaciones.exito(guardados === 1 ? 'Laboratorio actualizado' : `${guardados} laboratorios actualizados`);
    } catch (e) {
      this.notificaciones.error(e, 'No se guardaron todos los laboratorios');
    } finally {
      this.guardando.set(false);
      await this.recargarSinPerderBorrador();
    }
  }

  protected abrirForm(s: Software | null): void {
    this.formSoftware.set({ editando: s });
  }

  protected async guardarSoftware(datos: SoftwareNuevo): Promise<void> {
    if (!datos.nombre) {
      this.notificaciones.aviso('Escribe el nombre del programa.');
      return;
    }
    const editando = this.formSoftware()?.editando;
    this.guardando.set(true);
    try {
      if (editando) await this.servicio.editar(editando.id, datos);
      else await this.servicio.crear(datos);
      this.formSoftware.set(null);
      this.notificaciones.exito(editando ? 'Programa actualizado' : 'Programa agregado');
      await this.recargarSinPerderBorrador();
    } catch (e) {
      this.notificaciones.error(e, 'No se guardó el programa');
    } finally {
      this.guardando.set(false);
    }
  }

  protected async eliminar(s: Software): Promise<void> {
    const consecuencias = [
      ...(s.ambientes.length ? [`Se quitará de ${s.ambientes.length} laboratorio(s) y de sus PCs.`] : []),
      'Si solo dejó de usarse, mejor márcalo inactivo.',
    ];
    if (!(await this.confirmacion.pedir({ titulo: '¿Eliminar este programa?', mensaje: `Se borra ${s.nombre} del catálogo.`, consecuencias, aceptar: 'Sí, eliminar el programa' }))) return;
    try {
      await this.servicio.eliminar(s.id);
      this.notificaciones.exito('Programa eliminado');
      this.cambios.update((m) => new Map([...m].map(([lab, set]) => [lab, new Set([...set].filter((id) => id !== s.id))])));
      await this.recargarSinPerderBorrador();
    } catch (e) {
      this.notificaciones.error(e, 'No se eliminó el programa');
    }
  }

  protected async cargarPlantillas(): Promise<void> {
    this.cargandoPlantillas.set(true);
    try {
      this.plantillas.set(await this.servicio.plantillas());
      this.errorPlantillas.set(null);
    } catch (e) {
      if (this.plantillas().length) this.notificaciones.error(e, 'No se cargaron las plantillas');
      else this.errorPlantillas.set(e instanceof Error ? e.message : 'No se pudo cargar la información.');
    } finally {
      this.cargandoPlantillas.set(false);
    }
  }

  protected async guardarPlantilla(datos: PlantillaNueva): Promise<void> {
    if (!datos.nombre) {
      this.notificaciones.aviso('Escribe el nombre de la plantilla.');
      return;
    }
    const editando = this.formPlantilla()?.editando;
    this.guardando.set(true);
    try {
      if (editando) await this.servicio.editarPlantilla(editando.id, datos);
      else await this.servicio.crearPlantilla(datos);
      this.formPlantilla.set(null);
      this.notificaciones.exito('Plantilla guardada');
      await this.cargarPlantillas();
    } catch (e) {
      this.notificaciones.error(e, 'No se guardó la plantilla');
    } finally {
      this.guardando.set(false);
    }
  }

  protected async eliminarPlantilla(p: PlantillaAtencion): Promise<void> {
    if (!(await this.confirmacion.pedir({ titulo: '¿Eliminar esta plantilla?', mensaje: `Se borra la plantilla ${p.nombre}.`, aceptar: 'Sí, eliminar la plantilla' }))) return;
    try {
      await this.servicio.eliminarPlantilla(p.id);
      this.notificaciones.exito('Plantilla eliminada');
      await this.cargarPlantillas();
    } catch (e) {
      this.notificaciones.error(e, 'No se eliminó la plantilla');
    }
  }

  /** Reloads the catalogue and drops draft entries that now equal the saved state */
  private async recargarSinPerderBorrador(): Promise<void> {
    await this.cargar();
    this.cambios.update((m) => {
      const n = new Map<number, Set<number>>();
      for (const [lab, set] of m) {
        const original = this.guardado().get(lab) ?? new Set<number>();
        if (set.size !== original.size || [...set].some((id) => !original.has(id))) n.set(lab, set);
      }
      return n;
    });
  }
}
