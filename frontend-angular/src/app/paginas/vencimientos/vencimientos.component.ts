import { Component, computed, effect, inject, input, OnInit, signal, untracked } from '@angular/core';
import { ResaltarDirective } from '../../compartido/resaltar.directive';
import { ResaltadoService } from '../../core/resaltado.service';
import { BotonGuardarDirective } from '../../compartido/boton-guardar.directive';
import { confirmarGuardado } from '../../compartido/guardado';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { environment } from '../../../environments/environment';
import { CifraDirective } from '../../compartido/cifra.directive';
import { CampoFechaComponent } from '../../compartido/campo-fecha.component';
import { EstadoChipComponent } from '../../compartido/estado-chip.component';
import { EsqueletoComponent } from '../../compartido/esqueleto.component';
import { faseCarga } from '../../compartido/estado-carga';
import { EstadoErrorComponent } from '../../compartido/estado-error.component';
import { EstadoVacioComponent } from '../../compartido/estado-vacio.component';
import { FechaPipe } from '../../compartido/fecha.pipe';
import { senalDiferida } from '../../compartido/filtros.component';
import { AccionFila } from '../../compartido/acciones-fila';
import { AccionesFilaComponent } from '../../compartido/acciones-fila.component';
import { FiltroBarra, InterruptorBarra } from '../../compartido/barra-filtros';
import { BarraFiltrosComponent } from '../../compartido/barra-filtros.component';
import { IconoComponent } from '../../compartido/icono.component';
import { ModalComponent } from '../../compartido/modal.component';
import { PageHeaderComponent } from '../../compartido/page-header.component';
import { OpcionBuscador } from '../../compartido/buscador.component';
import { CatalogosService } from '../../core/catalogos.service';
import { InventarioService } from '../../core/inventario.service';
import { ConfirmacionService } from '../../core/confirmacion.service';
import { fechaActual, sumarDias } from '../../core/fechas';
import { NotificacionesService } from '../../core/notificaciones.service';
import { PermisosService } from '../../core/permisos.service';
import {
  NOMBRE_TIPO, RenovacionVencimiento, TIPOS_VENCIMIENTO, TipoVencimiento, Vencimiento, VencimientoDatos, VencimientosService,
} from '../../core/vencimientos.service';
import { agruparPorTramo, diasRestantes, ESTILOS_TRAMO, textoDias, tramoDe, TRAMOS, TramoVencimiento } from './urgencia';
import { formatoDinero } from './dinero';
import { BorradorVencimiento, VencimientoFormComponent } from './vencimiento-form.component';

interface BorradorRenovacion {
  item: Vencimiento;
  fecha_nueva: string | null;
  costo: string;
  nota: string;
}

/**
 * Vencimientos (container): licences, certificates, warranties, contracts and domains grouped by
 * urgency (vencido, 7, 15, 30 days, later). With `editar`: create, edit, renew (keeps the
 * history), archive and delete (only without renewals). With `ver` the list is read-only.
 */
@Component({
  selector: 'app-vencimientos',
  imports: [ResaltarDirective, BotonGuardarDirective, CifraDirective, FormsModule, NgTemplateOutlet, PageHeaderComponent, BarraFiltrosComponent, AccionesFilaComponent, EstadoVacioComponent, EsqueletoComponent, EstadoErrorComponent, EstadoChipComponent, IconoComponent,
    ModalComponent, CampoFechaComponent, FechaPipe, VencimientoFormComponent],
  template: `
    <app-page-header titulo="Vencimientos" [descripcion]="descripcion()"
                     [accion]="puedeEditar() ? 'Nuevo vencimiento' : ''" (accionar)="nuevo()" />

    @if (!archivados() && items().length) {
      <ul class="mb-4 flex flex-wrap gap-2" aria-label="Resumen por urgencia">
        @for (t of resumen(); track t.tramo) {
          <li><app-estado-chip [estado]="t.tramo" [mapa]="estilos" [etiqueta]="t.etiqueta + ' · '"><span class="tabular-nums" [appCifra]="t.total"></span></app-estado-chip></li>
        }
      </ul>
    }

    <app-barra-filtros etiqueta="Filtros de vencimientos" placeholder="Buscar por nombre, proveedor o notas"
                       [(busqueda)]="busqueda" [filtros]="filtrosBarra()" [interruptores]="interruptores()"
                       (elegir)="tipo.set($any($event.valor))" (alternar)="archivados.set(!archivados())" (limpiar)="limpiar()" />

    @if (fase() === 'cargando') {
      <app-esqueleto forma="tabla" [cantidad]="6" etiqueta="Cargando vencimientos…" />
    } @else if (fase() === 'error') {
      <app-estado-error titulo="No se pudieron cargar los vencimientos" [mensaje]="error()" [ocupado]="cargando()" (reintentar)="cargar()" />
    } @else if (grupos().length) {
      <div class="superficie-lista">
        <!-- One visual header for every group (the group tables keep their own header for screen readers) -->
        <table class="tabla tabla-lista hidden table-fixed md:table" aria-hidden="true">
          <ng-container *ngTemplateOutlet="columnas" />
          <thead><tr><th>Nombre</th><th>Tipo</th><th>Vence</th><th>Responsable</th><th class="text-right">Costo</th>
            @if (puedeEditar()) { <th></th> }</tr></thead>
        </table>
        @for (g of grupos(); track g.clave) {
          <section class="grupo-lista" [attr.aria-labelledby]="'grupo-' + g.clave">
            <h2 [id]="'grupo-' + g.clave" class="titulo-grupo">{{ g.etiqueta }} <span class="cuenta tabular-nums" [appCifra]="g.items.length"></span></h2>
            <!-- Same fixed column widths in every group so the columns line up (desktop) -->
            <table class="tabla tabla-lista tabla-apilada md:table-fixed">
              <ng-container *ngTemplateOutlet="columnas" />
              <thead class="sr-only">
                <tr><th scope="col">Nombre</th><th scope="col">Tipo</th><th scope="col">Vence</th><th scope="col">Responsable</th><th scope="col">Costo</th>
                  @if (puedeEditar()) { <th scope="col">Acciones</th> }</tr>
              </thead>
              <tbody>
                @for (v of g.items; track v.id) {
                  <tr appResaltar="vencimientos" [resaltarId]="v.id">
                    <td>
                      <span class="min-w-0">
                        <span class="block font-semibold text-texto">{{ v.nombre }}</span>
                        @if (v.proveedor || v.ambiente) {
                          <span class="block text-[13px] text-texto-3">{{ v.proveedor }}@if (v.proveedor && v.ambiente) { · }@if (v.ambiente) { <span class="font-mono">{{ v.ambiente }}</span> }</span>
                        }
                        @if (v.activo_codigo) {
                          <span class="block text-[13px] text-texto-3">Activo <span class="font-mono">{{ v.activo_codigo }}</span></span>
                        }
                      </span>
                    </td>
                    <td data-etiqueta="Tipo">{{ nombreTipo[v.tipo] }}@if (v.renovacion_automatica) { <span class="text-[13px] text-texto-3"> · automática</span> }</td>
                    <td data-etiqueta="Vence">
                      <span>
                        <span class="font-mono">{{ v.fecha_vencimiento | fecha }}</span>
                        <span class="ml-1.5 inline-block"><app-estado-chip [estado]="tramo(v)" [mapa]="estilos" [etiqueta]="dias(v)" /></span>
                      </span>
                    </td>
                    <td data-etiqueta="Responsable">{{ v.responsable ?? '—' }}</td>
                    <td data-etiqueta="Costo" class="md:text-right">
                      <span class="whitespace-nowrap font-mono">{{ dinero(v.costo, v.moneda) }}</span>
                    </td>
                    @if (puedeEditar()) {
                      <td class="celda-acciones">
                        <app-acciones-fila [acciones]="v.archivado ? accionesArchivado : accionesActivo" [nombre]="v.nombre"
                                           (elegir)="accion($event, v)" />
                      </td>
                    }
                  </tr>
                }
              </tbody>
            </table>
          </section>
        }
      </div>
    } @else {
      @if (cuentaFiltros()) {
        <app-estado-vacio class="tarjeta" variante="sin-resultados" titulo="Nada coincide con los filtros"
                          accion="Limpiar filtros" (accionar)="limpiar()" />
      } @else {
        <app-estado-vacio class="tarjeta" icono="vencimiento" titulo="Aún no registras vencimientos"
                          [descripcion]="puedeEditar() ? 'Agrega licencias, certificados, garantías o contratos y te avisaremos 30, 15 y 7 días antes.' : 'Cuando se registren, aparecerán aquí.'"
                          [accion]="puedeEditar() ? 'Nuevo vencimiento' : ''" (accionar)="nuevo()" />
      }
    }

    <ng-template #columnas>
      <colgroup>
        <col>
        <col class="w-28">
        <col class="w-56">
        <col class="w-40">
        <col class="w-44">
        @if (puedeEditar()) { <col class="w-40"> }
      </colgroup>
    </ng-template>

    <!-- Create / edit -->
    <app-modal [abierto]="!!borrador()" [titulo]="borrador()?.id ? 'Editar vencimiento' : 'Nuevo vencimiento'" ancho="lg" (cerrar)="borrador.set(null)">
      @if (borrador(); as b) {
        <app-vencimiento-form [borrador]="b" [responsables]="responsables()" [laboratorios]="catalogos.laboratorios()" [activos]="activos()"
                              [renovaciones]="historial()" (guardar)="guardar()" />
      }
      <ng-container pie>
        @if (borrador()?.id && !historial().length) {
          <button class="btn-fantasma mr-auto text-red-700" (click)="eliminar()"><app-icono nombre="eliminar" [tamano]="16" /> Eliminar</button>
        }
        <button class="btn-secundario" (click)="borrador.set(null)">Cancelar</button>
        <button class="btn-primario" type="submit" form="form-vencimiento" [disabled]="guardando()" [appBotonGuardar]="guardando()" [guardado]="guardado()">Guardar</button>
      </ng-container>
    </app-modal>

    <!-- Renew -->
    <app-modal [abierto]="!!renovacion()" titulo="Renovar" ancho="sm" (cerrar)="renovacion.set(null)">
      @if (renovacion(); as r) {
        <form id="form-renovar" class="space-y-3" (ngSubmit)="renovar()">
          <p class="text-sm text-texto-2">
            <span class="font-medium text-texto">{{ r.item.nombre }}</span> vence el
            <span class="font-mono">{{ r.item.fecha_vencimiento | fecha }}</span>. Indica hasta cuándo queda renovado.
          </p>
          <div>
            <label class="etiqueta" for="r-fecha">Nueva fecha de vencimiento *</label>
            <app-campo-fecha inputId="r-fecha" [(valor)]="r.fecha_nueva" [min]="minimoRenovacion(r.item)" [permitirBorrar]="false" />
          </div>
          <div>
            <label class="etiqueta" for="r-costo">Costo de la renovación ({{ r.item.moneda }})</label>
            <input id="r-costo" class="campo" type="number" min="0" step="0.01" inputmode="decimal" [(ngModel)]="r.costo" name="costo" placeholder="Opcional">
          </div>
          <div>
            <label class="etiqueta" for="r-nota">Nota</label>
            <input id="r-nota" class="campo" maxlength="500" [(ngModel)]="r.nota" name="nota" placeholder="Ej: Factura 1234, renovado por 1 año">
          </div>
        </form>
      }
      <ng-container pie>
        <button class="btn-secundario" (click)="renovacion.set(null)">Cancelar</button>
        <button class="btn-primario" type="submit" form="form-renovar" [disabled]="guardando()" [appBotonGuardar]="guardando()" [guardado]="guardado()">Renovar</button>
      </ng-container>
    </app-modal>
  `,
})
export class VencimientosComponent implements OnInit {
  private readonly servicio = inject(VencimientosService);
  private readonly permisos = inject(PermisosService);
  private readonly notificaciones = inject(NotificacionesService);
  private readonly confirmacion = inject(ConfirmacionService);
  protected readonly catalogos = inject(CatalogosService);
  private readonly inventario = inject(InventarioService);

  /** `?id=<item>` (link of a bell warning) opens that item in the edit form (bound by the router) */
  readonly id = input<string>();

  protected readonly tipos = TIPOS_VENCIMIENTO;
  protected readonly nombreTipo = NOMBRE_TIPO;
  protected readonly estilos = ESTILOS_TRAMO;
  protected readonly dinero = formatoDinero;
  protected readonly puedeEditar = computed(() => this.permisos.puedeEditar('vencimientos'));
  private readonly hoy = signal(fechaActual(environment.zonaHoraria));

  protected readonly busqueda = signal('');
  private readonly busquedaDiferida = senalDiferida(this.busqueda);
  protected readonly tipo = signal<TipoVencimiento | null>(null);
  protected readonly archivados = signal(false);

  protected readonly items = signal<Vencimiento[]>([]);
  protected readonly cargando = signal(false);
  protected readonly error = signal('');
  /** Loading -> error -> empty -> list (estado-carga.ts) */
  protected readonly fase = computed(() => faseCarga({ cargando: this.cargando(), error: this.error(), vacio: !this.grupos().length }));
  protected readonly responsables = signal<{ id: number; nombre: string }[]>([]);
  protected readonly activos = signal<OpcionBuscador[]>([]);
  protected readonly borrador = signal<BorradorVencimiento | null>(null);
  protected readonly historial = signal<RenovacionVencimiento[]>([]);
  protected readonly renovacion = signal<BorradorRenovacion | null>(null);
  private readonly resaltado = inject(ResaltadoService);
  protected readonly guardando = signal(false);
  /** The primary button shows "✓ Guardado" for a moment after a save (confirmarGuardado) */
  protected readonly guardado = signal(false);

  protected readonly accionesActivo: AccionFila[] = [
    { clave: 'renovar', texto: 'Renovar', icono: 'repetir' },
    { clave: 'editar', texto: 'Editar', icono: 'editar' },
    { clave: 'archivar', texto: 'Archivar', icono: 'archivar' },
  ];
  protected readonly accionesArchivado: AccionFila[] = [
    { clave: 'editar', texto: 'Editar', icono: 'editar' },
    { clave: 'archivar', texto: 'Desarchivar', icono: 'restaurar' },
  ];

  protected readonly filtrosBarra = computed<FiltroBarra[]>(() => [
    { clave: 'tipo', etiqueta: 'Tipo', valor: this.tipo(), opciones: this.tipos.map((t) => ({ valor: t.valor, texto: t.texto })) },
  ]);
  protected readonly interruptores = computed<InterruptorBarra[]>(() => [
    { clave: 'archivados', etiqueta: 'Archivados', icono: 'archivar', activo: this.archivados() },
  ]);

  protected readonly cuentaFiltros = computed(() => (this.busqueda().trim() ? 1 : 0) + (this.tipo() ? 1 : 0) + (this.archivados() ? 1 : 0));

  /** Urgency groups; archived items are one plain list */
  protected readonly grupos = computed(() => {
    if (this.archivados()) {
      const items = this.items();
      return items.length ? [{ clave: 'archivados', etiqueta: 'Archivados', items }] : [];
    }
    return agruparPorTramo(this.items(), this.hoy()).map((g) => ({ clave: g.tramo, etiqueta: g.etiqueta, items: g.items }));
  });

  protected readonly resumen = computed(() => {
    const grupos = agruparPorTramo(this.items(), this.hoy());
    return TRAMOS.filter((t) => t.tramo !== 'mas_adelante').map((t) => ({
      tramo: t.tramo,
      etiqueta: t.estilo.etiqueta,
      total: grupos.find((g) => g.tramo === t.tramo)?.items.length ?? 0,
    }));
  });

  protected readonly descripcion = computed(() => {
    const total = this.items().length;
    if (this.archivados()) return total === 1 ? '1 archivado' : `${total} archivados`;
    const vencidos = this.resumen().find((r) => r.tramo === 'vencido')?.total ?? 0;
    const pronto = this.resumen().filter((r) => r.tramo !== 'vencido').reduce((s, r) => s + r.total, 0);
    const n = (c: number, uno: string, varios: string) => `${c} ${c === 1 ? uno : varios}`;
    return `Licencias, certificados, garantías y contratos · ${n(total, 'activo', 'activos')} · ${n(vencidos, 'vencido', 'vencidos')} · ${pronto} en los próximos 30 días`;
  });

  constructor() {
    effect(() => {
      this.busquedaDiferida();
      this.tipo();
      this.archivados();
      untracked(() => void this.cargar());
    });
  }

  ngOnInit(): void {
    if (this.puedeEditar()) {
      this.servicio.responsables().then((r) => this.responsables.set(r)).catch(() => this.responsables.set([]));
      // Assets for the garantía picker (open to vencimientos ver); empty when it fails
      this.inventario.opciones('', 500).then((lista) => this.activos.set(lista.map((a) => ({
        id: a.id, texto: a.codigo_activo, subtexto: [a.marca, a.modelo, a.area_nombre].filter(Boolean).join(' · '),
      })))).catch(() => this.activos.set([]));
      if (!this.catalogos.ambientes().length) void this.catalogos.recargar('ambientes').catch(() => undefined);
      const id = Number(this.id());
      if (id) this.servicio.ver(id).then((v) => this.editar(v)).catch((e) => this.notificaciones.error(e, 'No se encontró el vencimiento'));
    }
  }

  protected async cargar(): Promise<void> {
    this.cargando.set(true);
    this.hoy.set(fechaActual(environment.zonaHoraria));
    try {
      this.items.set(await this.servicio.listar({ q: this.busquedaDiferida(), tipo: this.tipo(), archivados: this.archivados() }));
      this.error.set('');
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : String(e));
    } finally {
      this.cargando.set(false);
    }
  }

  protected limpiar(): void {
    this.busqueda.set('');
    this.tipo.set(null);
    this.archivados.set(false);
  }

  protected accion(clave: string, v: Vencimiento): void {
    if (clave === 'renovar') this.abrirRenovar(v);
    else if (clave === 'editar') void this.editar(v);
    else if (clave === 'archivar') void this.archivar(v);
  }

  protected tramo(v: Vencimiento): TramoVencimiento {
    return tramoDe(diasRestantes(v.fecha_vencimiento, this.hoy()));
  }

  protected dias(v: Vencimiento): string {
    return textoDias(diasRestantes(v.fecha_vencimiento, this.hoy()));
  }

  protected nuevo(): void {
    this.historial.set([]);
    this.borrador.set({
      id: null, tipo: this.tipo() ?? 'licencia', nombre: '', proveedor: '', fecha_vencimiento: null, renovacion_automatica: false,
      costo: '', moneda: 'BOB', responsable_id: null, ambiente_id: null, activo_id: null, notas: '',
    });
  }

  protected async editar(v: Vencimiento): Promise<void> {
    this.historial.set([]);
    this.borrador.set({
      id: v.id, tipo: v.tipo, nombre: v.nombre, proveedor: v.proveedor ?? '', fecha_vencimiento: v.fecha_vencimiento,
      renovacion_automatica: v.renovacion_automatica, costo: v.costo === null ? '' : String(v.costo), moneda: v.moneda,
      responsable_id: v.responsable_id, ambiente_id: v.ambiente_id, activo_id: v.activo_id, notas: v.notas ?? '',
    });
    try {
      const completo = await this.servicio.ver(v.id);
      if (this.borrador()?.id === v.id) this.historial.set(completo.renovaciones ?? []);
    } catch (e) {
      this.notificaciones.error(e, 'No se cargó el historial');
    }
  }

  private costo(texto: string | number | null): number | null {
    if (texto === null || String(texto).trim() === '') return null;
    const n = Number(texto);
    return Number.isFinite(n) && n >= 0 ? n : NaN;
  }

  protected async guardar(): Promise<void> {
    const b = this.borrador();
    if (!b) return;
    const costo = this.costo(b.costo);
    if (!b.nombre.trim()) return this.notificaciones.aviso('Escribe el nombre.');
    if (!b.fecha_vencimiento) return this.notificaciones.aviso('Elige la fecha de vencimiento.');
    if (Number.isNaN(costo)) return this.notificaciones.aviso('El costo debe ser un número positivo.');
    const datos: VencimientoDatos = {
      tipo: b.tipo, nombre: b.nombre.trim(), proveedor: b.proveedor.trim() || null, fecha_vencimiento: b.fecha_vencimiento,
      renovacion_automatica: b.renovacion_automatica, costo, moneda: b.moneda, responsable_id: b.responsable_id,
      ambiente_id: b.ambiente_id, activo_id: b.tipo === 'garantia' ? b.activo_id : null, notas: b.notas.trim() || null,
    };
    this.guardando.set(true);
    try {
      const guardado = b.id === null ? await this.servicio.crear(datos) : await this.servicio.actualizar(b.id, datos);
      this.notificaciones.exito(b.id === null ? 'Vencimiento registrado.' : 'Vencimiento guardado.');
      await confirmarGuardado(this.guardado);
      this.borrador.set(null);
      await this.cargar();
      this.resaltado.marcar('vencimientos', guardado.id);
    } catch (e) {
      this.notificaciones.error(e, 'No se guardó el vencimiento');
    } finally {
      this.guardando.set(false);
    }
  }

  /** The renewal must end after the current expiry date */
  protected minimoRenovacion(v: Vencimiento): string {
    return sumarDias(v.fecha_vencimiento, 1);
  }

  protected abrirRenovar(v: Vencimiento): void {
    const [a, m, d] = v.fecha_vencimiento.split('-');
    const unAnio = `${Number(a) + 1}-${m}-${m === '02' && d === '29' ? '28' : d}`;
    this.renovacion.set({ item: v, fecha_nueva: unAnio, costo: v.costo === null ? '' : String(v.costo), nota: '' });
  }

  protected async renovar(): Promise<void> {
    const r = this.renovacion();
    if (!r) return;
    const costo = this.costo(r.costo);
    if (!r.fecha_nueva || r.fecha_nueva <= r.item.fecha_vencimiento) {
      return this.notificaciones.aviso('La nueva fecha debe ser posterior al vencimiento actual.');
    }
    if (Number.isNaN(costo)) return this.notificaciones.aviso('El costo debe ser un número positivo.');
    this.guardando.set(true);
    try {
      await this.servicio.renovar(r.item.id, { fecha_nueva: r.fecha_nueva, costo, nota: r.nota.trim() || null });
      this.notificaciones.exito('Renovación registrada.');
      await confirmarGuardado(this.guardado);
      this.renovacion.set(null);
      await this.cargar();
      this.resaltado.marcar('vencimientos', r.item.id);
    } catch (e) {
      this.notificaciones.error(e, 'No se registró la renovación');
    } finally {
      this.guardando.set(false);
    }
  }

  protected async archivar(v: Vencimiento): Promise<void> {
    try {
      await this.servicio.archivar(v.id, !v.archivado);
      this.notificaciones.exito(v.archivado ? 'Vencimiento restaurado.' : 'Vencimiento archivado: ya no genera avisos.');
      await this.cargar();
    } catch (e) {
      this.notificaciones.error(e, 'No se pudo cambiar el estado');
    }
  }

  protected async eliminar(): Promise<void> {
    const b = this.borrador();
    if (!b?.id) return;
    const ok = await this.confirmacion.pedir({ titulo: 'Eliminar vencimiento', mensaje: `"${b.nombre}" se elimina. Si solo dejó de usarse, mejor archívalo.` });
    if (!ok) return;
    try {
      await this.servicio.eliminar(b.id);
      this.borrador.set(null);
      this.notificaciones.exito('Vencimiento eliminado.');
      await this.cargar();
    } catch (e) {
      this.notificaciones.error(e, 'No se eliminó el vencimiento');
    }
  }
}
