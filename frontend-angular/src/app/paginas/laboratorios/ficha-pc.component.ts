import { esNoEncontrado } from '../../core/errores';
import { Component, computed, effect, ElementRef, inject, input, signal, untracked, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { IconoComponent } from '../../compartido/icono.component';
import { EstadoErrorComponent } from '../../compartido/estado-error.component';
import { EstadoVacioComponent } from '../../compartido/estado-vacio.component';
import { Miga, PageHeaderComponent } from '../../compartido/page-header.component';
import { accionesFichaPc } from '../../core/acciones-ficha';
import { AuthService } from '../../core/auth.service';
import { rutaFichaPc, urlFichaPc } from '../../core/ficha-pc';
import { FichaPcService } from '../../core/ficha-pc.service';
import { FichaPc, TipoEventoPc } from '../../core/modelos';
import { NotificacionesService } from '../../core/notificaciones.service';
import { PermisosService } from '../../core/permisos.service';
import { prefiereMenosMovimiento } from '../../core/transiciones';
import { FichaPcDatosComponent } from './ficha-pc-datos.component';
import { FichaPcLineaComponent } from './ficha-pc-linea.component';
import { GuiasSugeridasComponent } from '../operacion/guias-sugeridas.component';

/**
 * Ficha de PC (container): `/laboratorios/:ambiente/pc/:pc` — lab code + PC id
 * (see core/ficha-pc.ts), usually opened from its QR on a phone. Loads the PC, its software and
 * its timeline. Two big actions on top: "Reportar falla" (operators with atenciones_labs editar)
 * opens the lab attention form with a correctivo for this PC and its lab, and "Ver historial y red"
 * jumps to the data (IP / MAC) and the timeline.
 */
@Component({
  selector: 'app-ficha-pc',
  imports: [EstadoErrorComponent, EstadoVacioComponent, FichaPcDatosComponent, FichaPcLineaComponent, IconoComponent, PageHeaderComponent, RouterLink, GuiasSugeridasComponent],
  template: `
    @if (ficha(); as f) {
      <app-page-header [titulo]="f.pc.etiqueta" [migas]="migas()"
                       [descripcion]="f.pc.ambiente.nombre + (f.pc.es_docente ? ' · PC del docente' : '')">
        <a acciones class="btn-secundario min-h-11" [routerLink]="['/laboratorios', f.pc.ambiente.codigo, 'etiquetas-qr']">
          <app-icono nombre="qr" [tamano]="16" /> Etiquetas QR del laboratorio
        </a>
      </app-page-header>
      <nav class="mb-4 grid gap-2 sm:flex sm:flex-wrap" aria-label="Acciones rápidas de la PC">
        @for (c of acciones(); track c) {
          @if (c === 'reportar') {
            <button type="button" class="btn-primario min-h-12 w-full justify-center text-base sm:w-auto" (click)="reportarFalla()"
                    [attr.aria-label]="'Reportar falla de ' + f.pc.etiqueta">
              <app-icono nombre="mantenimiento" [tamano]="20" /> Reportar falla
            </button>
          } @else {
            <button type="button" class="btn-secundario min-h-12 w-full justify-center text-base sm:w-auto" (click)="verHistorial()">
              <app-icono nombre="historial" [tamano]="20" /> Ver historial y red
            </button>
          }
        }
      </nav>
      <!-- Before reporting a failure: the guides for PC failures (correctivo) -->
      @if (auth.puedeOperar()) { <app-guias-sugeridas class="mb-4" categoria="correctivo" /> }
      <div #historialRed tabindex="-1" class="scroll-mt-4 rounded-tarjeta focus:outline-none" aria-label="Datos, red e historial de la PC">
        <app-ficha-pc-datos [pc]="f.pc" [software]="f.software" [urlQr]="urlQr()" />
        <div class="mt-4">
          <app-ficha-pc-linea [items]="f.linea.items" [total]="f.linea.total" [pagina]="f.linea.pagina" [porPagina]="f.linea.por_pagina"
                              [conteos]="f.conteos" [tipos]="tipos()" [cargando]="cargando()"
                              (tiposChange)="filtrar($event)" (paginaChange)="pagina.set($event)" />
        </div>
      </div>
    } @else if (noEncontrada()) {
      <app-estado-vacio titulo="No encontramos esta PC" variante="sin-resultados"
                        descripcion="Puede que se haya eliminado del inventario. Revisa el laboratorio en su croquis."
                        accion="Ir a laboratorios" (accionar)="router.navigate(['/laboratorios'])" />
    } @else if (error()) {
      <app-estado-error titulo="No se pudo cargar la ficha" [mensaje]="error()" [ocupado]="cargando()" (reintentar)="reintentar()" />
    } @else {
      <p class="p-8 text-center text-sm text-slate-500">Cargando la ficha…</p>
    }
  `,
})
export class FichaPcComponent {
  protected readonly auth = inject(AuthService);
  protected readonly router = inject(Router);
  private readonly servicio = inject(FichaPcService);
  private readonly notificaciones = inject(NotificacionesService);
  private readonly permisos = inject(PermisosService);

  /** Route params (withComponentInputBinding): lab code and PC id */
  readonly ambiente = input<string>('');
  readonly pc = input<string>('');

  protected readonly ficha = signal<FichaPc | null>(null);
  protected readonly cargando = signal(false);
  protected readonly noEncontrada = signal(false);
  /** First load failed for a reason other than "it does not exist" (network, 5xx, 403…) */
  protected readonly error = signal<string | null>(null);
  protected readonly tipos = signal<TipoEventoPc[]>([]);
  protected readonly pagina = signal(1);
  private readonly pcId = computed(() => Number(this.pc()) || 0);
  private pedido = 0;

  /** Same rule as the lab ticket form: operation plus atenciones_labs editar */
  protected readonly acciones = computed(() => accionesFichaPc(this.auth.puedeOperar(), this.permisos.puedeEditar('atenciones_labs')));
  private readonly historialRed = viewChild<ElementRef<HTMLElement>>('historialRed');

  protected readonly urlQr = computed(() => {
    const f = this.ficha();
    return f ? urlFichaPc(f.pc.ambiente.codigo, f.pc.id) : '';
  });

  protected readonly migas = computed<Miga[]>(() => {
    const f = this.ficha();
    return [{ etiqueta: 'Laboratorios', ruta: '/laboratorios' }, { etiqueta: f?.pc.ambiente.codigo ?? this.ambiente() }];
  });

  constructor() {
    effect(() => {
      const id = this.pcId();
      const tipos = this.tipos();
      const pagina = this.pagina();
      untracked(() => void this.cargar(id, tipos, pagina));
    });
  }

  protected reintentar(): void {
    void this.cargar(this.pcId(), this.tipos(), this.pagina());
  }

  protected filtrar(tipos: TipoEventoPc[]): void {
    this.tipos.set(tipos);
    this.pagina.set(1);
  }

  /** Jumps to the data (IP / MAC) and the timeline, and moves the focus there */
  protected verHistorial(): void {
    const destino = this.historialRed()?.nativeElement;
    if (!destino) return;
    destino.scrollIntoView({ behavior: prefiereMenosMovimiento() ? 'auto' : 'smooth', block: 'start' });
    destino.focus({ preventScroll: true });
  }

  protected reportarFalla(): void {
    const f = this.ficha();
    if (!f) return;
    void this.router.navigate(['/atenciones'], { queryParams: { lab: f.pc.ambiente.id, pc: f.pc.id, nuevo: 1 } });
  }

  private async cargar(id: number, tipos: TipoEventoPc[], pagina: number): Promise<void> {
    const pedido = ++this.pedido;
    if (!id) {
      this.noEncontrada.set(true);
      return;
    }
    this.cargando.set(true);
    try {
      const ficha = await this.servicio.ficha(id, tipos, pagina);
      if (pedido !== this.pedido) return;
      this.ficha.set(ficha);
      this.noEncontrada.set(false);
      this.error.set(null);
      // An old QR or link with a renamed lab code: fix the address bar
      if (ficha.pc.ambiente.codigo !== this.ambiente()) {
        void this.router.navigate(rutaFichaPc(ficha.pc.ambiente.codigo, id), { replaceUrl: true });
      }
    } catch (e) {
      if (pedido !== this.pedido) return;
      // With the ficha on screen keep it and toast; with nothing loaded, only a real 404 means "not found"
      if (this.ficha()) this.notificaciones.error(e, 'No se cargó la ficha');
      else if (esNoEncontrado(e)) this.noEncontrada.set(true);
      else this.error.set(e instanceof Error ? e.message : 'No se pudo cargar la información.');
    } finally {
      if (pedido === this.pedido) this.cargando.set(false);
    }
  }
}

