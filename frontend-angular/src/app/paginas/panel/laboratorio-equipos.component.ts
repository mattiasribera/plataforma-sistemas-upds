import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { EstadoChipComponent } from '../../compartido/estado-chip.component';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { IconoComponent } from '../../compartido/icono.component';
import { ModalComponent } from '../../compartido/modal.component';
import { AuthService } from '../../core/auth.service';
import { PermisosService } from '../../core/permisos.service';
import { CatalogosService } from '../../core/catalogos.service';
import { AmbientePc, CAMPOS_INVENTARIO_PC, EstadoPc, Software, SoftwarePc } from '../../core/modelos';
import { CampoFechaComponent } from '../../compartido/campo-fecha.component';
import { NotificacionesService } from '../../core/notificaciones.service';
import { OperacionService } from '../../core/operacion.service';
import { SoftwareService } from '../../core/software.service';
import { MarcaSoftwarePc, SoftwarePcComponent } from './software-pc.component';
import { ConfirmacionService } from '../../core/confirmacion.service';
import { PanelesService } from '../../core/paneles.service';
import { rutaFichaPc } from '../../core/ficha-pc';

/** Texto y color de cada estado de PC */
const ESTADOS: Record<EstadoPc, { texto: string; clase: string }> = {
  operativa: { texto: 'Activa', clase: 'bg-emerald-50 text-emerald-700' },
  inactiva: { texto: 'Inactiva', clase: 'bg-slate-200 text-slate-600' },
  mantenimiento: { texto: 'Mantenimiento', clase: 'bg-amber-50 text-amber-800' },
  baja: { texto: 'De baja', clase: 'bg-rose-50 text-rose-700' },
};

/**
 * Inventario de PCs de un laboratorio (dentro del detalle del laboratorio):
 * resumen por estado + lista de equipos con alta / edición / baja.
 * Cambiar el estado pide qué se reparó o por qué (queda en un ticket); dar
 * de baja solo lo hacen el administrador y el encargado.
 * Software (G7): the lab's software as chips and, per PC, its software states
 * (OK / Falta / Dañado, Django "Estados"); a change is recorded as a
 * "programas" attention, so it needs an operator and an active PC.
 */
@Component({
  selector: 'app-laboratorio-equipos',
  imports: [CampoFechaComponent, EstadoChipComponent, FormsModule, IconoComponent, ModalComponent, RouterLink, SoftwarePcComponent],
  template: `
    <section>
      <div class="mb-2 flex items-center justify-between gap-2">
        <button type="button" class="flex items-center gap-1 text-sm font-semibold text-slate-700" (click)="abierto.set(!abierto())">
          <app-icono nombre="siguiente" [tamano]="14" class="transition" [class.rotate-90]="abierto()" />
          Inventario detallado <span class="font-normal text-slate-400">({{ pcs().length }})</span>
        </button>
        <div class="flex flex-wrap justify-end gap-1.5">
          @if (codigoLab(); as codigo) {
            @if (pcs().length) {
              <a class="btn-secundario btn-sm" [routerLink]="['/laboratorios', codigo, 'etiquetas-qr']" (click)="paneles.cerrarTodos()" title="Hoja imprimible con el QR de cada PC">
                <app-icono nombre="qr" [tamano]="14" /> Etiquetas QR
              </a>
            }
          }
        @if (auth.puedeOperar()) {
            <button class="btn-secundario btn-sm" (click)="generar()" [disabled]="generando()" title="Crea PCs SCPC siguiendo la numeración, más la PC docente">
              <app-icono nombre="repetir" [tamano]="14" /> {{ generando() ? 'Generando…' : pcs().length ? 'Agregar más PCs' : 'Generar PCs' }}
            </button>
            <button class="btn-secundario btn-sm" (click)="nuevo()"><app-icono nombre="agregar" [tamano]="14" /> PC manual</button>
        }
        </div>
      </div>

      <!-- Software del laboratorio -->
      <div class="mb-2 flex flex-wrap items-center gap-1.5 text-xs">
        <span class="inline-flex items-center gap-1 font-semibold text-slate-600"><app-icono nombre="software" [tamano]="13" /> Software:</span>
        @for (s of softwareLab(); track s.id) {
          <span class="chip bg-slate-100 text-slate-700">{{ s.nombre }}</span>
        } @empty {
          <span class="text-slate-400">sin programas asignados</span>
        }
        <a class="text-marca-600 hover:underline" routerLink="/software" [queryParams]="{ lab: ambienteId() }">{{ permisos.puedeEditar('software') ? 'Editar lista' : 'Ver catálogo' }}</a>
      </div>

      <!-- Resumen por estado -->
      @if (pcs().length) {
        <div class="mb-2 flex flex-wrap gap-1.5 text-xs">
          <span class="chip bg-emerald-50 text-emerald-700">{{ cuenta().operativa }} activas</span>
          <span class="chip bg-slate-200 text-slate-600">{{ cuenta().inactiva }} inactivas</span>
          <span class="chip bg-amber-50 text-amber-800">{{ cuenta().mantenimiento }} en mantenimiento</span>
          <span class="chip bg-rose-50 text-rose-700">{{ cuenta().baja }} de baja</span>
        </div>
      }

      @if (abierto()) {
      <div class="space-y-1.5">
        @for (pc of pcs(); track pc.id) {
          <div class="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 px-3 py-2 hover:border-slate-300">
            <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500"><app-icono nombre="equipo" [tamano]="16" /></span>
            <div class="min-w-32 flex-1">
              <p class="text-sm font-semibold">@if (rutaFicha(pc); as ruta) { <a class="text-marca-700 hover:underline" [routerLink]="ruta" (click)="paneles.cerrarTodos()" title="Ver la ficha de la PC">{{ pc.etiqueta }}</a> } @else { {{ pc.etiqueta }} }@if (pc.es_docente) { <span class="chip ml-1 bg-marca-50 text-marca-700">docente</span> }</p>
              <p class="text-xs text-slate-500">{{ caracteristicas(pc) || 'Sin características registradas' }}</p>
              @if (pc.notas) { <p class="text-xs text-slate-400">{{ pc.notas }}</p> }
              @if (pc.estado !== 'operativa' && pc.estado_detalle) { <p class="text-xs" [class]="pc.estado === 'baja' ? 'text-rose-700' : 'text-amber-800'">{{ estados[pc.estado].texto }}: {{ pc.estado_detalle }}</p> }
              @else if (pc.estado === 'baja' && pc.motivo_baja) { <p class="text-xs text-rose-700">Baja: {{ pc.motivo_baja }}</p> }
              @if (pc.estado_en) { <p class="text-[11px] text-slate-400">Cambió {{ pc.cambio?.nombre_completo ?? '—' }}</p> }
            </div>
            <app-estado-chip [estado]="pc.estado" />
            <button class="btn-icono" (click)="abrirSoftware(pc)" title="Software de esta PC" [attr.aria-label]="'Software de ' + pc.etiqueta"><app-icono nombre="software" [tamano]="15" /></button>
            @if (auth.puedeOperar()) {
              <div class="flex gap-1">
                <button class="btn-icono" (click)="editar(pc)" title="Editar" aria-label="Editar"><app-icono nombre="editar" [tamano]="15" /></button>
                @if (permisos.puedeEditar('laboratorios')) {
                  <button class="btn-icono text-critico-texto" (click)="eliminar(pc)" title="Eliminar del inventario" aria-label="Eliminar del inventario"><app-icono nombre="eliminar" [tamano]="15" /></button>
                }
              </div>
            }
          </div>
        } @empty {
          <p class="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
            Aún no hay PCs registradas en este laboratorio.
          </p>
        }
      </div>
      }
    </section>

    <!-- Software states of one PC -->
    <app-modal [abierto]="!!pcSoftware()" [titulo]="'Software de ' + (pcSoftware()?.etiqueta ?? '')" ancho="md" (cerrar)="pcSoftware.set(null)">
      @if (pcSoftware(); as pc) {
        <app-software-pc [estados]="estadosSoftware()" [cargando]="cargandoSoftware()" [marcando]="marcando()"
                         [puedeMarcar]="puedeMarcarSoftware(pc)" [aviso]="avisoSoftware(pc)" (marcar)="marcarSoftware(pc, $event)" />
      }
      <ng-container pie>
        <button class="btn-secundario" (click)="pcSoftware.set(null)">Cerrar</button>
      </ng-container>
    </app-modal>

    <!-- Alta / edición de una PC -->
    <app-modal [abierto]="!!formulario()" [titulo]="editando() ? 'Editar PC' : 'Nueva PC'" ancho="md" (cerrar)="formulario.set(null)">
      @if (formulario(); as f) {
        <form class="grid gap-3 sm:grid-cols-2" (ngSubmit)="guardar()" id="form-pc">
          <div class="sm:col-span-2">
            <label for="le-etiqueta" class="etiqueta">Etiqueta *</label>
            <input id="le-etiqueta" maxlength="30" class="campo" [(ngModel)]="f.etiqueta" name="etiqueta" placeholder="Ej: PC-01">
          </div>
          <div>
            <label for="le-procesador" class="etiqueta">Procesador</label>
            <input id="le-procesador" maxlength="60" class="campo" [(ngModel)]="f.procesador" name="procesador" placeholder="Ej: Core i5">
          </div>
          <div>
            <label for="le-ram" class="etiqueta">RAM</label>
            <input id="le-ram" maxlength="60" class="campo" [(ngModel)]="f.ram" name="ram" placeholder="Ej: 8 GB">
          </div>
          <div>
            <label for="le-almacenamiento" class="etiqueta">Almacenamiento</label>
            <input id="le-almacenamiento" maxlength="60" class="campo" [(ngModel)]="f.almacenamiento" name="almacenamiento" placeholder="Ej: 256 GB SSD">
          </div>
          <div>
            <label for="le-estado" class="etiqueta">Estado *</label>
            <select id="le-estado" class="campo" [(ngModel)]="f.estado" name="estado" [disabled]="estadoOriginal === 'baja' && !permisos.puedeEditar('laboratorios')">
              <option value="operativa">Activa</option>
              <option value="inactiva">Inactiva</option>
              <option value="mantenimiento">Mantenimiento</option>
              <option value="baja" [disabled]="!permisos.puedeEditar('laboratorios')">De baja{{ permisos.puedeEditar('laboratorios') ? '' : ' (solo encargado)' }}</option>
            </select>
          </div>
          @if (cambiaEstado(f)) {
            <div class="sm:col-span-2">
              <label for="le-detalle" class="etiqueta">{{ f.estado === 'operativa' ? '¿Qué se reparó?' : f.estado === 'baja' ? 'Motivo de la baja' : 'Motivo del cambio' }} *</label>
              <textarea id="le-detalle" maxlength="300" class="campo" rows="2" [(ngModel)]="detalle" name="detalle" placeholder="Queda en un ticket a tu nombre"></textarea>
            </div>
          }
          <label class="flex items-center gap-2 text-sm sm:col-span-2">
            <input type="checkbox" [(ngModel)]="f.es_docente" name="es_docente"> Es la PC de la mesa del docente
          </label>
          <div class="sm:col-span-2">
            <label for="le-notas" class="etiqueta">Notas</label>
            <textarea id="le-notas" maxlength="500" class="campo" rows="2" [(ngModel)]="f.notas" name="notas" placeholder="Ej: sin mouse, pantalla con rayas…"></textarea>
          </div>
          <fieldset class="grid gap-3 border-t border-slate-200 pt-3 sm:col-span-2 sm:grid-cols-2">
            <legend class="pr-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Inventario</legend>
            @for (c of camposInventario; track c.campo) {
              <div [class.sm:col-span-2]="c.campo === 'perifericos' || c.campo === 'monitor'">
                <label class="etiqueta" [for]="'pc-' + c.campo">{{ c.etiqueta }}</label>
                <input [id]="'pc-' + c.campo" [maxlength]="c.max" class="campo" [(ngModel)]="f[c.campo]" [name]="c.campo" [placeholder]="c.ejemplo">
              </div>
            }
            <div>
              <label class="etiqueta" for="pc-fecha-compra">Fecha de compra</label>
              <app-campo-fecha inputId="pc-fecha-compra" [valor]="f.fecha_compra ?? null" [max]="f.garantia_hasta ?? null" (valorChange)="f.fecha_compra = $event" />
            </div>
            <div>
              <label class="etiqueta" for="pc-garantia">Garantía hasta</label>
              <app-campo-fecha inputId="pc-garantia" [valor]="f.garantia_hasta ?? null" [min]="f.fecha_compra ?? null" (valorChange)="f.garantia_hasta = $event" />
            </div>
          </fieldset>
        </form>
      }
      <ng-container pie>
        <button class="btn-secundario" (click)="formulario.set(null)">Cancelar</button>
        <button class="btn-primario" type="submit" form="form-pc" [disabled]="guardando()">{{ guardando() ? 'Guardando…' : 'Guardar' }}</button>
      </ng-container>
    </app-modal>
  `,
})
export class LaboratorioEquiposComponent {
  private readonly confirmacion = inject(ConfirmacionService);
  protected readonly auth = inject(AuthService);
  protected readonly permisos = inject(PermisosService);
  private readonly catalogos = inject(CatalogosService);
  private readonly notificaciones = inject(NotificacionesService);
  private readonly operacion = inject(OperacionService);
  private readonly software = inject(SoftwareService);

  readonly ambienteId = input.required<number>();
  protected readonly paneles = inject(PanelesService);

  protected readonly estados = ESTADOS;
  protected readonly camposInventario = CAMPOS_INVENTARIO_PC;
  protected readonly formulario = signal<Partial<AmbientePc> | null>(null);
  /** Estado con el que se abrió el formulario (para saber si cambió) */
  protected estadoOriginal: EstadoPc = 'operativa';
  /** Qué se reparó / por qué, si cambia el estado */
  protected detalle = '';
  protected readonly editando = signal(false);
  protected readonly guardando = signal(false);
  protected readonly generando = signal(false);
  /** Lista detallada plegada: el croquis ya muestra las PCs */
  protected readonly abierto = signal(false);

  /** Software assigned to this lab (chips) */
  protected readonly softwareLab = signal<Software[]>([]);
  /** PC whose software states are open */
  protected readonly pcSoftware = signal<AmbientePc | null>(null);
  protected readonly estadosSoftware = signal<SoftwarePc[]>([]);
  protected readonly cargandoSoftware = signal(false);
  protected readonly marcando = signal<number | null>(null);

  constructor() {
    // Reload the lab's software when the panel switches lab
    effect(() => {
      const id = this.ambienteId();
      this.softwareLab.set([]);
      this.software.deLaboratorio(id).then(
        (lista) => { if (this.ambienteId() === id) this.softwareLab.set(lista); },
        () => { /* tolerant read, like Django: the room still shows */ },
      );
    });
  }

  /** PCs de este laboratorio */
  protected readonly pcs = computed(() => this.catalogos.pcsPorAmbiente().get(this.ambienteId()) ?? []);

  /** Conteo por estado para el resumen */
  protected readonly cuenta = computed(() => {
    const r = { operativa: 0, inactiva: 0, mantenimiento: 0, baja: 0 };
    for (const pc of this.pcs()) r[pc.estado]++;
    return r;
  });

  /** ¿Se eligió otro estado? (solo admin/encargado pueden) */
  protected cambiaEstado(f: Partial<AmbientePc>): boolean {
    return this.auth.puedeOperar() && (f.estado ?? 'operativa') !== this.estadoOriginal;
  }

  protected puedeMarcarSoftware(pc: AmbientePc): boolean {
    return this.auth.puedeOperar() && pc.estado === 'operativa';
  }

  protected avisoSoftware(pc: AmbientePc): string | null {
    if (!this.auth.puedeOperar()) return null;
    return pc.estado === 'operativa' ? null : 'La PC no está activa: pásala a Activa para marcar su software (cada cambio queda como atención).';
  }

  protected abrirSoftware(pc: AmbientePc): void {
    this.pcSoftware.set(pc);
    void this.cargarEstados(pc.id);
  }

  private async cargarEstados(pcId: number): Promise<void> {
    this.cargandoSoftware.set(true);
    try {
      const lista = await this.software.dePc(pcId);
      if (this.pcSoftware()?.id === pcId) this.estadosSoftware.set(lista);
    } catch (e) {
      this.notificaciones.error(e, 'No se pudieron cargar los estados');
    } finally {
      this.cargandoSoftware.set(false);
    }
  }

  protected async marcarSoftware(pc: AmbientePc, m: MarcaSoftwarePc): Promise<void> {
    this.marcando.set(m.softwareId);
    try {
      const r = await this.software.marcarEnPc(pc.id, m.softwareId, m.estado);
      if (r.atencion_id) this.notificaciones.exito('Estado guardado; quedó registrado como atención.');
      await this.cargarEstados(pc.id);
    } catch (e) {
      this.notificaciones.error(e, 'No se pudo marcar');
    } finally {
      this.marcando.set(null);
    }
  }

  protected caracteristicas(pc: AmbientePc): string {
    return [pc.procesador, pc.ram, pc.almacenamiento].filter(Boolean).join(' · ');
  }

  protected nuevo(): void {
    this.editando.set(false);
    const orden = (this.pcs().at(-1)?.orden ?? this.pcs().length) + 1;
    this.estadoOriginal = 'operativa';
    this.detalle = '';
    this.formulario.set({ ambiente_id: this.ambienteId(), estado: 'operativa', orden, es_docente: false });
  }

  /** Crea en lote las PCs del laboratorio con nomenclatura SCPC (SCPC + nº lab + nº máquina) */
  protected async generar(): Promise<void> {
    const lab = this.catalogos.mapaAmbientes().get(this.ambienteId());
    const num = (lab?.codigo.replace(/\D/g, '') || String(this.ambienteId())).replace(/^0+/, '') || String(this.ambienteId());
    const pregunta = this.pcs().length
      ? `¿Cuántas PCs nuevas agregar? Seguirán la numeración (SCPC${num}…).`
      : `¿Cuántas PCs de alumnos tiene este laboratorio? Se crearán SCPC${num}01, SCPC${num}02… y la PCDOCENTE${num}.`;
    const texto = prompt(pregunta, this.pcs().length ? '1' : '30');
    if (texto === null) return;
    const cantidad = Number(texto);
    if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > 100) {
      this.notificaciones.aviso('Escribe un número entre 1 y 100.');
      return;
    }
    this.generando.set(true);
    try {
      const creadas = await this.operacion.generarPcs(this.ambienteId(), cantidad);
      await this.catalogos.recargar('ambiente_pcs');
      this.notificaciones.exito(`${creadas} PC(s) creadas.`);
    } catch (e) {
      this.notificaciones.error(e, 'No se generaron');
    } finally {
      this.generando.set(false);
    }
  }

  protected editar(pc: AmbientePc): void {
    this.editando.set(true);
    this.estadoOriginal = pc.estado;
    this.detalle = '';
    this.formulario.set({ ...pc });
  }

  protected async guardar(): Promise<void> {
    const datos = this.formulario();
    if (!datos) return;
    if (!datos.etiqueta?.trim()) {
      this.notificaciones.aviso('Escriba la etiqueta de la PC (ej: PC-01).');
      return;
    }
    const cambia = this.cambiaEstado(datos);
    if (cambia && this.detalle.trim().length < 3) {
      this.notificaciones.aviso(datos.estado === 'operativa' ? 'Escriba qué se reparó.' : 'Escriba el motivo del cambio de estado.');
      return;
    }
    const fila: Record<string, unknown> = {
      ...(datos.id ? { id: datos.id } : {}),
      ambiente_id: this.ambienteId(),
      etiqueta: datos.etiqueta.trim(),
      procesador: datos.procesador?.trim() || null,
      ram: datos.ram?.trim() || null,
      almacenamiento: datos.almacenamiento?.trim() || null,
      notas: datos.notas?.trim() || null,
      orden: datos.orden ?? 0,
      es_docente: !!datos.es_docente,
      fecha_compra: datos.fecha_compra || null,
      garantia_hasta: datos.garantia_hasta || null,
    };
    for (const { campo } of CAMPOS_INVENTARIO_PC) fila[campo] = datos[campo]?.trim() || null;
    this.guardando.set(true);
    try {
      // El estado no se guarda aquí: una PC nueva entra activa y el cambio va por la función (deja ticket)
      if (!datos.id) fila['estado'] = 'operativa';
      const guardada = (await this.catalogos.guardar('ambiente_pcs', fila)) as unknown as { id: number };
      if (cambia && datos.estado) {
        await this.operacion.cambiarEstadoPcs([guardada.id], datos.estado, this.detalle.trim(), true);
        await this.catalogos.recargar('ambiente_pcs');
      }
      this.notificaciones.exito('Guardado.');
      this.formulario.set(null);
    } catch (e) {
      this.notificaciones.error(e, 'No se guardó');
    } finally {
      this.guardando.set(false);
    }
  }

  /** Eliminar del inventario: solo admin y encargado (el resto la da de baja) */
  protected async eliminar(pc: AmbientePc): Promise<void> {
    if (!this.permisos.puedeEditar('laboratorios')) {
      this.notificaciones.aviso('Solo el administrador o el encargado pueden eliminar una PC. Si ya no sirve, dala de baja desde el croquis.');
      return;
    }
    if (!(await this.confirmacion.pedir({ titulo: '¿Eliminar esta PC del inventario?', mensaje: `Se borra ${pc.etiqueta} para siempre.`, consecuencias: ['Si solo ya no funciona, mejor dala de baja (queda el historial).'], aceptar: 'Sí, eliminar la PC' }))) return;
    try {
      await this.catalogos.eliminar('ambiente_pcs', pc.id);
      this.notificaciones.exito('Eliminado.');
    } catch (e) {
      this.notificaciones.error(e, 'No se pudo eliminar');
    }
  }

  /** Lab code (routes of the ficha and the QR sheet) */
  protected readonly codigoLab = computed(() => this.catalogos.mapaAmbientes().get(this.ambienteId())?.codigo ?? null);

  /** Ficha de PC route (null while the labs catalogue is not loaded) */
  protected rutaFicha(pc: AmbientePc): string[] | null {
    const codigo = this.catalogos.mapaAmbientes().get(pc.ambiente_id)?.codigo;
    return codigo ? rutaFichaPc(codigo, pc.id) : null;
  }
}
