import { CdkDrag, CdkDragDrop, CdkDropList, CdkDropListGroup } from '@angular/cdk/drag-drop';
import { Component, computed, inject, input, OnInit, output, signal } from '@angular/core';
import { BotonGuardarDirective } from '../../compartido/boton-guardar.directive';
import { confirmarGuardado } from '../../compartido/guardado';
import { ModalComponent } from '../../compartido/modal.component';
import { AuthService } from '../../core/auth.service';
import { UsuarioSistema } from '../../core/modelos';
import { NotificacionesService } from '../../core/notificaciones.service';
import { ModuloPermiso, NivelPermiso, rangoNivel } from '../../core/permisos';
import { CambiosPermisos, ModuloMatriz, PermisosUsuario, UsuariosService } from '../../core/usuarios.service';

/** Draft per module: an explicit level (exception) or null (role default) */
type Borrador = Partial<Record<ModuloPermiso, NivelPermiso | null>>;

/** Board columns, lowest level first (the order the ‹ › buttons move along) */
const COLUMNAS: readonly {
  nivel: NivelPermiso;
  /** Phones stack the columns: what is granted comes first */
  orden: string;
  texto: string;
  ayuda: string;
  marco: string;
  cabecera: string;
  punto: string;
  tarjeta: string;
}[] = [
  {
    nivel: 'sin_acceso',
    orden: 'order-3 sm:order-none',
    texto: 'Sin acceso',
    ayuda: 'No aparece en su menú.',
    marco: 'border-borde bg-superficie-2',
    cabecera: 'bg-superficie-3 text-texto-2',
    punto: 'bg-texto-3',
    tarjeta: 'border-l-borde-fuerte',
  },
  {
    nivel: 'ver',
    orden: 'order-2 sm:order-none',
    texto: 'Ver',
    ayuda: 'Puede consultar, no modificar.',
    marco: 'border-acento-suave bg-superficie-2',
    cabecera: 'bg-acento-suave text-acento-texto',
    punto: 'bg-acento',
    tarjeta: 'border-l-acento',
  },
  {
    nivel: 'editar',
    orden: 'order-1 sm:order-none',
    texto: 'Editar',
    ayuda: 'Puede consultar y modificar.',
    marco: 'border-ok-fondo bg-superficie-2',
    cabecera: 'bg-ok-fondo text-ok-texto',
    punto: 'bg-ok-punto',
    tarjeta: 'border-l-ok-punto',
  },
];

/**
 * Per-user permission board (Usuarios → "Permisos"): three columns (Sin acceso, Ver,
 * Editar) with one card per screen module, so what is active reads at a glance. A card
 * moves by drag and drop or with its ‹ › buttons (keyboard and phones); its left stripe
 * takes the column colour, and exceptions show the role level, and "Volver al del rol" clears them. Only changed modules are sent; the server audits every change.
 * A modal on desktop, a full-height sheet on phones (`app-modal`).
 */
@Component({
  selector: 'app-permisos-usuario',
  imports: [BotonGuardarDirective, CdkDrag, CdkDropList, CdkDropListGroup, ModalComponent],
  template: `
    <app-modal [abierto]="true" [titulo]="'Permisos de ' + usuario().nombre_completo" ancho="xl" (cerrar)="cerrar.emit()">
      <p class="mb-3 text-sm text-texto-2">
        Por defecto cada pantalla sigue al rol <b>{{ usuario().role }}</b>. Una excepción cambia el acceso solo para esta persona.
        @if (soloLectura()) { <span class="block text-texto-3">Solo puedes ver estos permisos.</span> }
      </p>
      @if (esDeveloper()) {
        <p class="mb-3 rounded-control border border-acento bg-acento-suave px-3 py-2 text-sm text-acento-texto" role="note">
          Cuenta developer: tiene acceso completo a todas las pantallas, sin importar este tablero.
        </p>
      }
      @if (cargando()) {
        <p class="py-8 text-center text-sm text-texto-3" role="status">Cargando permisos…</p>
      } @else if (error()) {
        <div class="py-8 text-center text-sm">
          <p class="text-critico-texto">No se pudieron cargar los permisos.</p>
          <button type="button" class="btn-secundario btn-sm mt-2" (click)="cargar()">Reintentar</button>
        </div>
      } @else {
        <div cdkDropListGroup class="grid gap-3 sm:grid-cols-3">
          @for (col of columnas; track col.nivel) {
            <section class="flex min-w-0 flex-col rounded-control border" [class]="col.marco + ' ' + col.orden"
                     [attr.aria-label]="col.texto + ': ' + enColumna(col.nivel).length + ' pantallas'">
              <header class="flex items-center justify-between gap-2 rounded-t-control px-3 py-2" [class]="col.cabecera">
                <h3 class="flex items-center gap-2 text-sm font-semibold">
                  <span class="size-2.5 rounded-full" [class]="col.punto" aria-hidden="true"></span>{{ col.texto }}
                </h3>
                <span class="chip bg-superficie text-texto-2">{{ enColumna(col.nivel).length }}</span>
              </header>
              <p class="px-3 pt-1.5 text-xs text-texto-3">{{ col.ayuda }}</p>
              <ul cdkDropList [cdkDropListData]="col.nivel" [cdkDropListEnterPredicate]="admite"
                  (cdkDropListDropped)="soltar($event)" class="flex min-h-24 flex-1 flex-col gap-1.5 p-2">
                @for (m of enColumna(col.nivel); track m.codigo) {
                  <li cdkDrag [cdkDragData]="m" [cdkDragDisabled]="!editable(m.codigo)" [cdkDragStartDelay]="{ touch: 250, mouse: 0 }"
                      class="rounded-lg border border-l-4 border-borde bg-superficie px-2.5 py-2 shadow-sm"
                      [class]="col.tarjeta" [class.cursor-grab]="editable(m.codigo)">
                    <div class="flex items-center gap-1.5">
                      <p class="min-w-0 flex-1 text-sm font-medium" [class]="col.nivel === 'sin_acceso' ? 'text-texto-3' : 'text-texto'">{{ m.etiqueta }}</p>
                      @if (editable(m.codigo)) {
                        @if (puedeMover(m, -1)) {
                          <button type="button" class="toque grid size-7 shrink-0 place-items-center rounded-md border border-borde text-texto-2 hover:bg-superficie-3"
                                  (click)="mover(m, -1)" [attr.aria-label]="'Pasar ' + m.etiqueta + ' a ' + textoVecino(m, -1)" [title]="'Pasar a ' + textoVecino(m, -1)">‹</button>
                        }
                        @if (puedeMover(m, 1)) {
                          <button type="button" class="toque grid size-7 shrink-0 place-items-center rounded-md border border-borde text-texto-2 hover:bg-superficie-3"
                                  (click)="mover(m, 1)" [attr.aria-label]="'Pasar ' + m.etiqueta + ' a ' + textoVecino(m, 1)" [title]="'Pasar a ' + textoVecino(m, 1)">›</button>
                        }
                      }
                    </div>
                    @if (esExcepcion(m.codigo) || cambiado(m.codigo) || m.nivel_maximo !== 'editar' || esPropioUsuarios(m.codigo)) {
                      <p class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                        @if (esExcepcion(m.codigo)) {
                          <span class="chip bg-acento-suave text-acento-texto" [title]="'El rol le da: ' + textoNivel(defectoDe(m.codigo))">Excepción · rol: {{ textoNivel(defectoDe(m.codigo)) }}</span>
                          @if (editable(m.codigo)) {
                            <button type="button" class="toque text-acento-texto underline-offset-2 hover:underline" (click)="alRol(m.codigo)">Volver al del rol</button>
                          }
                        }
                        @if (cambiado(m.codigo)) { <span class="chip bg-atencion-fondo text-atencion-texto">Sin guardar</span> }
                        @if (m.nivel_maximo !== 'editar') { <span class="text-texto-3">Solo lectura</span> }
                        @if (esPropioUsuarios(m.codigo)) { <span class="text-texto-3">No puedes cambiar tu propio acceso.</span> }
                      </p>
                    }
                  </li>
                } @empty {
                  <li class="rounded-lg border border-dashed border-borde p-3 text-center text-xs text-texto-3">Ninguna pantalla</li>
                }
              </ul>
            </section>
          }
        </div>
      }
      <ng-container pie>
        <button type="button" class="btn-secundario" (click)="cerrar.emit()">{{ soloLectura() ? 'Cerrar' : 'Cancelar' }}</button>
        @if (!soloLectura()) {
          <button type="button" class="btn-primario" (click)="guardar()" [disabled]="guardando() || !cambios().length" [appBotonGuardar]="guardando()" [guardado]="guardado()">
            {{ cambios().length ? 'Guardar (' + cambios().length + ')' : 'Guardar' }}
          </button>
        }
      </ng-container>
    </app-modal>
  `,
})
export class PermisosUsuarioComponent implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly servicio = inject(UsuariosService);
  private readonly notificaciones = inject(NotificacionesService);

  readonly usuario = input.required<Pick<UsuarioSistema, 'usuario_id' | 'nombre_completo' | 'role'>>();
  /** The viewer has usuarios ver only */
  readonly soloLectura = input(false);
  /** The viewer is this user (their own `usuarios` level is locked) */
  readonly propio = input(false);
  readonly cerrar = output<void>();

  protected readonly columnas = COLUMNAS;
  protected readonly modulos = signal<ModuloMatriz[]>([]);
  private readonly datos = signal<PermisosUsuario | null>(null);
  /** Exceptions as saved (null = role default) */
  private readonly original = computed<Borrador>(() => {
    const d = this.datos();
    const base: Borrador = {};
    for (const m of this.modulos()) base[m.codigo] = d?.excepciones[m.codigo]?.nivel ?? null;
    return base;
  });
  /** Developer account (full access whatever the board says) */
  protected readonly esDeveloper = computed(() => this.datos()?.es_developer === true);
  protected readonly borrador = signal<Borrador>({});
  protected readonly cargando = signal(true);
  protected readonly error = signal(false);
  protected readonly guardando = signal(false);
  /** The primary button shows "✓ Guardado" for a moment after a save (confirmarGuardado) */
  protected readonly guardado = signal(false);

  /** Modules whose draft differs from what is saved */
  protected readonly cambios = computed(() =>
    this.modulos().map((m) => m.codigo).filter((c) => (this.borrador()[c] ?? null) !== (this.original()[c] ?? null)),
  );

  ngOnInit(): void {
    void this.cargar();
  }

  protected async cargar(): Promise<void> {
    this.cargando.set(true);
    this.error.set(false);
    try {
      const [matriz, datos] = await Promise.all([this.servicio.matrizPermisos(), this.servicio.permisos(this.usuario().usuario_id)]);
      this.modulos.set(matriz.modulos);
      this.datos.set(datos);
      this.borrador.set({ ...this.original() });
    } catch {
      this.error.set(true);
    } finally {
      this.cargando.set(false);
    }
  }

  private defecto(modulo: ModuloPermiso): NivelPermiso {
    return this.datos()?.defecto[modulo] ?? 'sin_acceso';
  }

  /** Level shown: the draft exception, else the role default */
  protected nivel(modulo: ModuloPermiso): NivelPermiso {
    return this.borrador()[modulo] ?? this.defecto(modulo);
  }

  protected esExcepcion(modulo: ModuloPermiso): boolean {
    return (this.borrador()[modulo] ?? null) !== null;
  }

  protected esPropioUsuarios(modulo: ModuloPermiso): boolean {
    return this.propio() && modulo === 'usuarios';
  }

  protected editable(modulo: ModuloPermiso): boolean {
    return !this.soloLectura() && !this.esPropioUsuarios(modulo);
  }

  /** Above the module cap (read-only screens) */
  protected supera(nivel: NivelPermiso, m: ModuloMatriz): boolean {
    return rangoNivel(nivel) > rangoNivel(m.nivel_maximo);
  }

  /** Picking the role default level clears the exception; any other level is an exception */
  protected elegir(modulo: ModuloPermiso, nivel: NivelPermiso): void {
    this.borrador.update((b) => ({ ...b, [modulo]: nivel === this.defecto(modulo) ? null : nivel }));
  }

  protected defectoDe(modulo: ModuloPermiso): NivelPermiso {
    return this.defecto(modulo);
  }

  protected enColumna(nivel: NivelPermiso): ModuloMatriz[] {
    return this.modulos().filter((m) => this.nivel(m.codigo) === nivel);
  }

  protected textoNivel(nivel: NivelPermiso): string {
    return COLUMNAS.find((c) => c.nivel === nivel)?.texto ?? nivel;
  }

  /** Unsaved change on this module */
  protected cambiado(modulo: ModuloPermiso): boolean {
    return this.cambios().includes(modulo);
  }

  private vecino(m: ModuloMatriz, paso: -1 | 1): NivelPermiso | null {
    return COLUMNAS[rangoNivel(this.nivel(m.codigo)) + paso]?.nivel ?? null;
  }

  protected textoVecino(m: ModuloMatriz, paso: -1 | 1): string {
    const destino = this.vecino(m, paso);
    return destino ? this.textoNivel(destino) : '';
  }

  protected puedeMover(m: ModuloMatriz, paso: -1 | 1): boolean {
    const destino = this.vecino(m, paso);
    return destino !== null && this.editable(m.codigo) && !this.supera(destino, m);
  }

  protected mover(m: ModuloMatriz, paso: -1 | 1): void {
    const destino = this.vecino(m, paso);
    if (destino && this.puedeMover(m, paso)) this.elegir(m.codigo, destino);
  }

  /** A card only enters a column it may take (editable, within the module cap) */
  protected readonly admite = (drag: CdkDrag<ModuloMatriz>, lista: CdkDropList<NivelPermiso>): boolean =>
    this.editable(drag.data.codigo) && !this.supera(lista.data, drag.data);

  protected soltar(e: CdkDragDrop<NivelPermiso, NivelPermiso, ModuloMatriz>): void {
    if (e.container === e.previousContainer) return;
    if (this.admite(e.item, e.container)) this.elegir(e.item.data.codigo, e.container.data);
  }

  protected alRol(modulo: ModuloPermiso): void {
    this.borrador.update((b) => ({ ...b, [modulo]: null }));
  }

  protected async guardar(): Promise<void> {
    const cambios: CambiosPermisos = {};
    for (const c of this.cambios()) cambios[c] = this.borrador()[c] ?? null;
    if (!Object.keys(cambios).length) return;
    this.guardando.set(true);
    try {
      const datos = await this.servicio.guardarPermisos(this.usuario().usuario_id, cambios);
      await confirmarGuardado(this.guardado);
      this.datos.set(datos);
      this.borrador.set({ ...this.original() });
      this.notificaciones.exito('Permisos guardados.');
      // Own changes reshape the session's menu and guards right away
      if (this.propio()) await this.auth.recargarPerfil();
    } catch (e) {
      this.notificaciones.error(e, 'No se guardaron los permisos');
    } finally {
      this.guardando.set(false);
    }
  }
}
