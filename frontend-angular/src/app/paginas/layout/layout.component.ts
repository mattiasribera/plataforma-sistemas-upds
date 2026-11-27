import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, effect, inject, OnInit, signal, untracked } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, NavigationEnd, ResolveEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { filter, fromEvent, map } from 'rxjs';
import { IconoComponent } from '../../compartido/icono.component';
import { PanelLateralComponent } from '../../compartido/panel-lateral.component';
import { CampanaAvisosComponent } from './campana-avisos.component';
import { EstadoOperacionesService } from './estado-operaciones.service';
import { PastillaEstadoComponent } from './pastilla-estado.component';
import { FranjaAnuncioComponent } from './franja-anuncio.component';
import { PublicarAnuncioComponent } from './publicar-anuncio.component';
import { AnuncioEquipoService } from '../../core/anuncio-equipo.service';
import { LineaEstadoComponent } from './linea-estado.component';
import { TemaService } from '../../core/tema.service';
import { AuthService, ROLES_VER_COMO } from '../../core/auth.service';
import { CatalogosService } from '../../core/catalogos.service';
import { ROLES_SOPORTE } from '../../core/modelos';
import { PanelesService } from '../../core/paneles.service';
import { EQUIPO_SEDE, NOMBRE_APP, SEDE, SEDE_CORTA } from '../../core/marca';
import { PendientesSoporteService } from '../../core/pendientes-soporte.service';
import { PermisosService } from '../../core/permisos.service';
import { BandaVerComoComponent, nombreVista } from './banda-ver-como.component';
import { BandaDemoComponent } from './banda-demo.component';
import { AccionPanel, ContadorMenu, ItemMenu, menuVisible, rutaActiva, rutaMenuActiva } from './menu';
import { necesitaCatalogos } from './rutas-sin-catalogos';

/** Dónde se recuerda si el menú lateral está achicado */
const CLAVE_MENU = 'laboratorios-menu-colapsado';
/** Keys of the sidebar groups the user closed (JSON array) */
const CLAVE_GRUPOS = 'upds.menu.grupos-cerrados';

function leerColapsado(): boolean {
  try {
    return localStorage.getItem(CLAVE_MENU) === '1';
  } catch {
    return false;
  }
}

function leerGruposCerrados(): ReadonlySet<string> {
  try {
    const valor: unknown = JSON.parse(localStorage.getItem(CLAVE_GRUPOS) ?? '[]');
    return new Set(Array.isArray(valor) ? valor.filter((v): v is string => typeof v === 'string') : []);
  } catch {
    return new Set();
  }
}

/**
 * App shell (E2): grouped, collapsible sidebar (`menu.ts`) with the UPDS lockup, top bar
 * (time, date and own horario line on desktop for Técnicos and Jefes), content and side panels for the
 * forms. Loads the catalogues on entry.
 */
@Component({
  selector: 'app-layout',
  imports: [NgTemplateOutlet, RouterOutlet, RouterLink, IconoComponent, PanelLateralComponent, CampanaAvisosComponent, LineaEstadoComponent, PastillaEstadoComponent, FranjaAnuncioComponent, PublicarAnuncioComponent, BandaVerComoComponent, BandaDemoComponent],
  providers: [EstadoOperacionesService],
  template: `
    <div class="flex h-full flex-col">
    <!-- Developer "Ver como" / QA mode banner on top, with the way out (the open phone drawer covers it) -->
    <app-banda-ver-como class="relative z-20 shrink-0" />
    <!-- Public portfolio demo notice (only when the backend runs in demo mode) -->
    <app-banda-demo class="relative z-20 shrink-0" />
    <div class="flex min-h-0 flex-1">
      @if (menuAbierto()) {
        <div class="fixed inset-0 z-30 bg-black/40 lg:hidden" animate.enter="entra-fundido" animate.leave="sale-fundido" (click)="menuAbierto.set(false)"></div>
      }

      <!-- Sidebar (E2): light in light mode, navy in dark; collapses to an icon rail on desktop -->
      <aside class="fixed inset-y-0 left-0 z-30 flex w-64 flex-col border-r border-borde bg-lateral text-texto-2 transition-[transform,width] duration-(--mov-lento) ease-(--curva-entrada) lg:relative lg:translate-x-0"
             [class.-translate-x-full]="!menuAbierto()" [class.shadow-sombra-3]="menuAbierto()" [class.lg:shadow-none]="menuAbierto()" [class.lg:w-16]="colapsado()">
        <div class="flex items-center px-4 pt-5 pb-4" [class.lg:justify-center]="colapsado()" [class.lg:px-2]="colapsado()">
          <ng-container *ngTemplateOutlet="logotipo; context: { compacto: colapsado() }" />
          <!-- Collapse handle on the sidebar edge, so the lockup keeps the full width -->
          <button class="absolute top-6 -right-3 z-10 hidden h-6 w-6 items-center justify-center rounded-full border border-borde-fuerte bg-superficie text-texto-3 shadow-sombra-1 hover:text-texto lg:flex" (click)="alternarMenu()"
                  [title]="colapsado() ? 'Mostrar el menú' : 'Ocultar el menú'" [attr.aria-label]="colapsado() ? 'Mostrar el menú' : 'Ocultar el menú'"
                  [attr.aria-expanded]="!colapsado()">
            <app-icono [nombre]="colapsado() ? 'siguiente' : 'anterior'" [tamano]="14" />
          </button>
        </div>

        <nav class="scroll-menu flex-1 overflow-y-auto overscroll-contain px-3 pb-3" [class.lg:px-2]="colapsado()" [class.riel-menu]="colapsado()" aria-label="Menú principal">
          @for (g of grupos(); track g.clave; let primero = $first) {
            <div [class.mt-4]="!primero">
              <!-- Groups are told apart by their label and spacing; on the collapsed rail the label becomes a thin separator -->
              <button type="button" class="flex w-full items-center justify-between rounded-md px-2.5 pb-1.5 font-titulo text-[12.5px] font-semibold text-texto-3 transition hover:text-texto"
                      [class.lg:hidden]="colapsado()" [attr.aria-expanded]="abierto(g.clave)" [attr.aria-controls]="'menu-grupo-' + g.clave" (click)="alternarGrupo(g.clave)">
                {{ g.etiqueta }}
                <app-icono [nombre]="abierto(g.clave) ? 'abajo' : 'siguiente'" [tamano]="14" />
              </button>
              @if (!primero) { <hr class="mx-2 mb-2 hidden border-borde" [class.lg:block]="colapsado()" aria-hidden="true"> }
              <div class="grupo-menu" [class.grupo-cerrado]="!abierto(g.clave)">
              <ul [id]="'menu-grupo-' + g.clave" class="grid gap-px">
                <!-- Quick actions open a side-panel form; the first one is the group's primary action -->
                @for (acc of g.acciones; track acc.accion; let principal = $first) {
                  <li class="mb-1">
                    <button type="button" class="flex min-h-[38px] w-full min-w-0 items-center gap-[11px] rounded-[10px] px-2.5 font-titulo text-sm font-semibold transition"
                            [class]="principal ? 'bg-acento text-white shadow-sombra-1 hover:bg-acento-hover' : 'border border-borde-fuerte text-texto hover:bg-superficie-3'"
                            [class.lg:justify-center]="colapsado()" [class.lg:px-0]="colapsado()"
                            [title]="acc.etiqueta" [attr.aria-label]="acc.etiqueta" (click)="abrirAccion(acc.accion)">
                      <app-icono [nombre]="acc.icono" [tamano]="17" /> <span class="truncate" [class.lg:hidden]="colapsado()">{{ acc.etiqueta }}</span>
                    </button>
                  </li>
                }
                @for (item of g.items; track item.ruta) {
                  <li>
                    <a [routerLink]="item.ruta" [class.enlace-menu-activo]="item.ruta === rutaActual()" [attr.aria-current]="item.ruta === rutaActual() ? 'page' : null"
                       (click)="menuAbierto.set(false)" [title]="etiquetaItem(item)" [attr.aria-label]="etiquetaItem(item)"
                       class="enlace-menu" [class.lg:justify-center]="colapsado()" [class.lg:px-0]="colapsado()">
                      <app-icono [nombre]="item.icono" [tamano]="17" /> <span class="truncate" [class.lg:hidden]="colapsado()">{{ item.etiqueta }}</span>
                      @if (cuenta(item.contador); as n) { <span class="cuenta-menu" aria-hidden="true">{{ n }}</span> }
                    </a>
                  </li>
                }
              </ul>
              </div>
            </div>
          }
        </nav>

        @if (auth.esDeveloper()) {
          <!-- Only on developer accounts: full sidebar on, plain view of the role off -->
          <button type="button" role="switch" class="toque mx-3 mb-2 flex items-center gap-2.5 rounded-[14px] px-3 py-2 text-[13px] font-medium hover:bg-superficie-3"
                  [class]="auth.modoDeveloper() ? 'bg-acento-suave text-acento-texto' : 'bg-superficie-2 text-texto-2'"
                  [class.lg:mx-2]="colapsado()" [class.lg:justify-center]="colapsado()" [class.lg:px-0]="colapsado()"
                  [attr.aria-checked]="auth.modoDeveloper()" aria-label="Modo developer" (click)="auth.alternarModoDeveloper()"
                  [disabled]="auth.vistaComo() !== null" [class.opacity-50]="auth.vistaComo() !== null"
                  [title]="auth.vistaComo() ? 'Sal de “Ver como” para usar el modo developer' : auth.modoDeveloper() ? 'Modo developer: todo el menú' : 'Vista normal del rol'">
            <app-icono nombre="capas" [tamano]="18" />
            <span class="flex-1 text-left" [class.lg:hidden]="colapsado()">Modo developer</span>
            <span class="relative h-5 w-9 shrink-0 rounded-full transition-colors" [class.lg:hidden]="colapsado()"
                  [class]="auth.modoDeveloper() ? 'bg-acento' : 'bg-borde-fuerte'" aria-hidden="true">
              <span class="absolute top-0.5 size-4 rounded-full bg-white shadow transition-all" [class]="auth.modoDeveloper() ? 'left-[18px]' : 'left-0.5'"></span>
            </span>
          </button>
          <!-- "Ver como": UI-only view of a role (developer powers stay) or the API's read-only QA mode -->
          <label class="mx-3 mb-2 flex min-w-0 items-center gap-2.5 px-3 text-[13px] text-texto-2" [class.lg:hidden]="colapsado()">
            <span class="shrink-0">Ver como</span>
            <select data-ver-como class="campo min-h-9 min-w-0 flex-1 py-1 text-[13px]" aria-label="Ver como" (change)="elegirVista($any($event.target).value)">
              <option value="" [selected]="valorVista() === ''">Developer</option>
              <optgroup label="Vista (mis permisos)">
                @for (r of rolesVista; track r) { <option [value]="'ui:' + r" [selected]="valorVista() === 'ui:' + r">{{ nombre(r) }}</option> }
              </optgroup>
              <optgroup label="Modo QA (solo lectura)">
                @for (r of rolesVista; track r) { <option [value]="'qa:' + r" [selected]="valorVista() === 'qa:' + r">QA · {{ nombre(r) }}</option> }
              </optgroup>
            </select>
          </label>
        }

        <div class="mx-3 mb-3.5 flex items-center gap-2.5 rounded-[14px] bg-superficie-2 p-2.5" [class.lg:mx-2]="colapsado()" [class.lg:flex-col]="colapsado()" [class.lg:gap-1]="colapsado()" [class.lg:px-1]="colapsado()">
          <div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-superficie-3 font-titulo text-[12.5px] font-bold text-texto-2"
               [title]="(auth.perfil()?.nombre_completo ?? '') + ' · ' + (auth.perfil()?.rol ?? '')">{{ iniciales() }}</div>
          <div class="min-w-0 flex-1" [class.lg:hidden]="colapsado()">
            <p class="truncate text-[13.5px] font-semibold text-texto">{{ auth.perfil()?.nombre_completo }}</p>
            <p class="truncate text-[12.5px] text-texto-3">{{ nombreRol() }}</p>
          </div>
          <button class="rounded-md p-2 text-texto-3 hover:bg-superficie-3 hover:text-texto" (click)="tema.alternar()"
                  [title]="tema.modo() === 'oscuro' ? 'Modo claro' : 'Modo oscuro'" [attr.aria-label]="tema.modo() === 'oscuro' ? 'Activar modo claro' : 'Activar modo oscuro'">
            <app-icono [nombre]="tema.modo() === 'oscuro' ? 'sol' : 'luna'" [tamano]="18" />
          </button>
          <button class="rounded-md p-2 text-texto-3 hover:bg-superficie-3 hover:text-texto" (click)="salir()" title="Cerrar sesión" aria-label="Cerrar sesión"><app-icono nombre="salir" [tamano]="18" /></button>
        </div>
        <!-- Deployment's team and campus, always visible as a quiet watermark (not on the collapsed rail) -->
        <p data-sede class="mx-3 -mt-1.5 mb-3 truncate text-center text-[11.5px] text-texto-3" [class.lg:hidden]="colapsado()">{{ sede }}</p>
      </aside>

      <!-- Content -->
      <div class="flex min-w-0 flex-1 flex-col">
        <!-- Phones: compact header (menu, logo, status pill, avisos).
             Desktop: time, date and own horario (Técnicos and Jefes) and the Registrar atención action; every role keeps the avisos bell. -->
        <!-- No backdrop-filter here: it would trap the fixed bottom sheet inside the header -->
        <header class="relative z-20 bg-lateral lg:bg-transparent">
          <div class="flex items-center gap-1 px-2 py-1.5 lg:min-h-16 lg:gap-4 lg:px-6 lg:pt-3 lg:pb-0">
            <button class="btn-fantasma min-h-11 min-w-11 lg:hidden" (click)="menuAbierto.set(true)" aria-label="Abrir menú" [attr.aria-expanded]="menuAbierto()"><app-icono nombre="menu" /></button>
            <div class="min-w-0 flex-1 lg:hidden">
              <ng-container *ngTemplateOutlet="logotipo; context: { compacto: false, sinEsferas: true, sinNombre: tieneEstado() }" />
              <!-- Campus watermark on phones, where the sidebar footer is off-canvas -->
              <p data-sede-movil class="mt-0.5 truncate text-[10.5px] leading-none text-texto-3">{{ sedeCorta }}</p>
            </div>
            @if (tieneEstado()) { <app-linea-estado class="hidden lg:flex" /> }
            <div class="ml-auto flex shrink-0 items-center gap-1 lg:gap-2">
              <!-- Desktop only: on phones the bar is full; the Jefe publishes from his home there -->
              @if (puedeAnunciar()) { <app-publicar-anuncio class="hidden lg:block" /> }
              @if (tieneEstado()) { <app-pastilla-estado /> }
              <app-campana-avisos />
              @if (registroEnBarra()) {
                <a routerLink="/soporte/atenciones/nueva" class="btn-primario hidden min-h-10 lg:inline-flex"><app-icono nombre="agregar" [tamano]="16" /> Registrar atención</a>
              }
            </div>
          </div>
        </header>
        <!-- Team announcement until dismissed: outside the scrolling content, always in view -->
        @if (tieneEstado()) { <app-franja-anuncio /> }

        <!-- relative: absolutely positioned content (the charts' sr-only data tables) stays inside this
             scroll box instead of stretching the whole page and adding a second, empty scroll -->
        <main class="contenido-ruta relative flex-1 overflow-y-auto px-4 pt-2 pb-4 lg:p-6">
          <!-- Pages wait for the shared catalogs; the homes (route data sinCatalogos) render at once -->
          @if (esperaCatalogos() && errorCarga()) {
            <div class="tarjeta border-critico-punto/40 bg-critico-fondo p-4 text-sm text-critico-texto">
              No se pudieron cargar los datos: {{ errorCarga() }}
              <button class="btn-secundario btn-sm ml-2" (click)="cargar()">Reintentar</button>
            </div>
          } @else if (esperaCatalogos() && !catalogos.cargado()) {
            <div class="flex h-64 items-center justify-center text-texto-3" role="status">
              <span class="mr-3 inline-flex gap-[3px]" aria-hidden="true"><i class="esfera"></i><i class="esfera esfera-verde"></i><i class="esfera esfera-azul"></i></span>
              Cargando datos…
            </div>
          } @else {
            <router-outlet />
          }
        </main>
      </div>
    </div>

    <!-- Logo lockup (E2): the three shield spheres + UPDS wordmark + "Operaciones" -->
    <ng-template #logotipo let-compacto="compacto" let-sinEsferas="sinEsferas" let-sinNombre="sinNombre">
      <a routerLink="/" class="flex min-w-0 items-center gap-2 rounded-md" [attr.aria-label]="nombreApp + ', inicio'" [title]="nombreApp">
        <!-- The phone top bar drops the spheres, and next to the status pill also "Operaciones" on narrow phones,
             to leave room for the pill and the avisos bell -->
        @if (!sinEsferas) { <span class="inline-flex shrink-0 items-center gap-[3px]" aria-hidden="true"><i class="esfera"></i><i class="esfera esfera-verde"></i><i class="esfera esfera-azul"></i></span> }
        <img src="logotipo-upds.png" alt="" width="65" height="17" class="logotipo-upds h-[17px] w-auto shrink-0" [class.lg:hidden]="compacto">
        <span class="h-[18px] w-px shrink-0 bg-borde-fuerte" [class]="sinNombre ? 'max-[26.875rem]:hidden' : ''" [class.lg:hidden]="compacto" aria-hidden="true"></span>
        <span [class]="sinNombre ? 'max-[26.875rem]:hidden' : ''" class="shrink-0 font-titulo text-sm font-semibold whitespace-nowrap text-texto-2" [class.lg:hidden]="compacto">Operaciones</span>
      </a>
    </ng-template>

    </div>

    @if (catalogos.cargado()) { <app-panel-lateral /> }
  `,
})
export class LayoutComponent implements OnInit {
  protected readonly auth = inject(AuthService);
  protected readonly catalogos = inject(CatalogosService);
  private readonly paneles = inject(PanelesService);
  protected readonly tema = inject(TemaService);
  private readonly router = inject(Router);
  private readonly pendientes = inject(PendientesSoporteService);

  protected readonly menuAbierto = signal(false);
  /** Pantalla grande: menú achicado a solo íconos (se recuerda en este navegador) */
  protected readonly colapsado = signal(leerColapsado());
  protected readonly errorCarga = signal('');

  /** Sidebar groups the session can see (`menu.ts`) */
  protected readonly grupos = computed(() => menuVisible(this.auth));
  /** Groups the user closed (remembered in this browser); every group starts open */
  private readonly cerrados = signal<ReadonlySet<string>>(leerGruposCerrados());
  /** Roles of the developer "Ver como" selector */
  protected readonly rolesVista = ROLES_VER_COMO;
  protected readonly nombre = nombreVista;
  /** Selector value: '' (developer), 'ui:<Role>' or 'qa:<Role>' */
  protected readonly valorVista = computed(() => {
    const rol = this.auth.vistaComo();
    return rol ? `${this.auth.qaActivo() ? 'qa' : 'ui'}:${rol}` : '';
  });
  /** Visible name of the session's Soporte role */
  protected readonly nombreRol = computed(() => ROLES_SOPORTE.find((r) => r.valor === this.auth.role())?.texto ?? '');
  protected readonly nombreApp = NOMBRE_APP;
  protected readonly sede = `${EQUIPO_SEDE} · ${SEDE}`;
  protected readonly sedeCorta = `${EQUIPO_SEDE} · ${SEDE_CORTA}`;
  /** Técnicos and Jefes have a Soporte presence state: their pill sits next to the bell */
  protected readonly tieneEstado = computed(() => this.auth.esAdmin() || this.auth.esTecnico());
  private readonly estadoOperaciones = inject(EstadoOperacionesService);
  private readonly permisos = inject(PermisosService);
  private readonly anuncios = inject(AnuncioEquipoService);
  /** Who publishes the team announcement (the backend asks soporte_gestion editar): megaphone in the top bar */
  protected readonly puedeAnunciar = computed(() => this.permisos.puedeEditar('soporte_gestion'));
  /** Desktop "Registrar atención" in the top bar, on every page: only for Técnicos, who register all day.
   *  Jefes rarely do: theirs is on the Atenciones de soporte list (as is everyone's on phones) */
  protected readonly registroEnBarra = computed(() => this.auth.esTecnico() && this.permisos.puedeEditar('soporte_atenciones'));
  /** Current URL, updated on every finished navigation */
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );
  /** Whether the page being opened needs the shared catalogs: decided once its routes are resolved,
   *  before it is activated, so a page that needs them never renders with them still empty */
  protected readonly esperaCatalogos = toSignal(
    this.router.events.pipe(
      filter((e): e is ResolveEnd => e instanceof ResolveEnd),
      map((e) => necesitaCatalogos(e.state.root)),
    ),
    { initialValue: necesitaCatalogos(inject(ActivatedRoute).snapshot.root) },
  );
  /** The sidebar entry of the current page (the most specific one: Insumos, not Inventario too) */
  protected readonly rutaActual = computed(() =>
    rutaMenuActiva(this.grupos().flatMap((g) => g.items.map((i) => i.ruta)), this.url()),
  );

  constructor() {
    // Sidebar counts: read on navigation and when the tab comes back (throttled, no polling)
    effect(() => {
      this.url();
      untracked(() => void this.pendientes.refrescar());
    });
    fromEvent(document, 'visibilitychange')
      .pipe(
        filter(() => document.visibilityState === 'visible'),
        takeUntilDestroyed(),
      )
      .subscribe(() => void this.pendientes.refrescar());
    // The group holding the current page opens itself, so the active item is always in view
    effect(() => {
      const url = this.url();
      const activo = this.grupos().find((g) => g.items.some((i) => rutaActiva(i.ruta, url)));
      if (activo && untracked(this.cerrados).has(activo.clave)) this.fijarGrupo(activo.clave, true);
    });
  }

  ngOnInit(): void {
    void this.cargar();
    if (this.tieneEstado()) {
      this.estadoOperaciones.iniciar();
      this.anuncios.iniciar();
    }
  }

  /** Live count of a sidebar link; null or 0 shows nothing */
  protected cuenta(contador: ContadorMenu | undefined): number | null {
    return contador === 'pendientesSoporte' ? this.pendientes.mias() : null;
  }

  /** Accessible name and tooltip: the label plus its count */
  protected etiquetaItem(item: ItemMenu): string {
    const n = this.cuenta(item.contador);
    return n ? `${item.etiqueta} (${n})` : item.etiqueta;
  }

  protected abierto(clave: string): boolean {
    return !this.cerrados().has(clave);
  }

  protected alternarGrupo(clave: string): void {
    this.fijarGrupo(clave, !this.abierto(clave));
  }

  private fijarGrupo(clave: string, abrir: boolean): void {
    const siguiente = new Set(this.cerrados());
    if (abrir) siguiente.delete(clave);
    else siguiente.add(clave);
    this.cerrados.set(siguiente);
    try {
      localStorage.setItem(CLAVE_GRUPOS, JSON.stringify([...siguiente]));
    } catch {
      // Sin almacenamiento: solo dura esta sesión
    }
  }

  /** Achica o agranda el menú lateral; el contenido usa el espacio que queda */
  protected alternarMenu(): void {
    this.colapsado.update((c) => !c);
    try {
      localStorage.setItem(CLAVE_MENU, this.colapsado() ? '1' : '0');
    } catch {
      // Sin almacenamiento: solo dura esta sesión
    }
  }

  /** Iniciales del usuario para el avatar */
  protected iniciales(): string {
    return (this.auth.perfil()?.nombre_completo ?? '?').split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
  }

  protected async cargar(): Promise<void> {
    this.errorCarga.set('');
    try {
      await this.catalogos.cargarTodo();
    } catch (e) {
      this.errorCarga.set(e instanceof Error ? e.message : String(e));
    }
  }

  /** Applies the "Ver como" selector ('' = back to the developer) */
  protected async elegirVista(valor: string): Promise<void> {
    const [modo, rol] = valor.split(':');
    const elegido = ROLES_VER_COMO.find((r) => r === rol) ?? null;
    this.menuAbierto.set(false);
    await this.auth.elegirVistaComo(elegido, modo === 'qa');
  }

  /** Sidebar quick action: opens its side-panel form */
  protected abrirAccion(accion: AccionPanel): void {
    this.menuAbierto.set(false);
    if (accion === 'asignacion') this.paneles.abrirAsignacion();
    else this.paneles.abrirReserva();
  }

  protected async salir(): Promise<void> {
    this.paneles.cerrarTodos();
    await this.auth.cerrarSesion();
    await this.router.navigateByUrl('/login');
  }
}
