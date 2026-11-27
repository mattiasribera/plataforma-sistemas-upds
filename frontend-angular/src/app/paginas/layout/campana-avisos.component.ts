import { Component, DestroyRef, ElementRef, HostListener, inject, signal } from '@angular/core';
import { SenalDirective } from '../../compartido/senal.directive';
import { Router } from '@angular/router';
import { FechaPipe } from '../../compartido/fecha.pipe';
import { IconoComponent } from '../../compartido/icono.component';
import { Aviso, AvisosService, TipoAviso } from '../../core/avisos.service';
import { NotificacionesService } from '../../core/notificaciones.service';

/** Icon per aviso tipo (keys of `app-icono`); exported for its spec */
export const ICONO_AVISO: Record<TipoAviso, string> = {
  atencion_urgente: 'alerta',
  solicitud_baja: 'equipo',
  cierre_pendiente: 'cierre',
  vencimiento: 'vencimiento',
  escalado_soporte: 'soporte',
  devuelto_lab: 'restaurar',
  suplencia_solicitada: 'ceder',
  suplencia_resuelta: 'usuarios',
  stock_bajo: 'insumo',
  lab_sin_apertura: 'abrirLab',
  mantenimiento_vencido: 'preventivo',
  cuenta_en_espera: 'cuentas',
};

/**
 * Page an aviso opens. Accounts waiting for approval are handled on `/usuarios`; avisos
 * written before that stored `/auxiliares`, so the tipo decides, not the stored link.
 */
export function destinoAviso(a: Pick<Aviso, 'tipo' | 'enlace'>): string | null {
  if (a.tipo === 'cuenta_en_espera') return '/usuarios';
  return a.enlace || null;
}

/**
 * Header bell: unread count (polled by AvisosService), a dropdown with the
 * latest avisos and "Marcar todo como leído". Opening an aviso marks it read
 * and goes to its page.
 */
@Component({
  selector: 'app-campana-avisos',
  imports: [SenalDirective, IconoComponent, FechaPipe],
  host: { class: 'relative block' },
  template: `
    <button type="button" class="btn-fantasma relative min-h-11 min-w-11 justify-center" (click)="alternar()"
            [appSenal]="avisos.leido() ? avisos.noLeidos() : null" senalModo="sube" senalClase="sacudir"
            [attr.aria-expanded]="abierto()" aria-controls="panel-avisos" aria-haspopup="true"
            [attr.aria-label]="avisos.noLeidos() ? 'Avisos: ' + avisos.noLeidos() + ' sin leer' : 'Avisos'" title="Avisos">
      <app-icono nombre="campana" [tamano]="20" />
      @if (avisos.noLeidos()) {
        <span class="absolute top-1 right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-bold text-white">
          {{ avisos.noLeidos() > 99 ? '99+' : avisos.noLeidos() }}
        </span>
      }
    </button>

    @if (abierto()) {
      <div id="panel-avisos" animate.enter="entra-flotante" animate.leave="sale-fundido" class="tarjeta absolute right-0 z-40 mt-2 w-[min(22rem,calc(100vw-2rem))] shadow-lg" role="dialog" aria-label="Avisos">
        <div class="flex items-center justify-between gap-2 border-b border-slate-100 px-3 py-2">
          <p class="font-semibold">Avisos</p>
          <button type="button" class="btn-fantasma btn-sm pointer-coarse:min-h-11" [disabled]="!avisos.noLeidos()" (click)="leerTodos()">
            <app-icono nombre="leidos" [tamano]="16" /> Marcar todo como leído
          </button>
        </div>
        <ul class="max-h-[60vh] divide-y divide-slate-100 overflow-y-auto" role="status">
          @for (a of lista(); track a.id) {
            <li>
              <button type="button" class="flex w-full items-start gap-3 px-3 py-2.5 text-left hover:bg-slate-50" (click)="abrir(a)">
                <span class="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
                      [class]="a.tipo === 'atencion_urgente' ? 'bg-red-100 text-red-700' : 'bg-marca-50 text-marca-700'">
                  <app-icono [nombre]="icono[a.tipo]" [tamano]="16" />
                </span>
                <span class="min-w-0 flex-1">
                  <span class="block text-sm" [class.font-semibold]="!a.leido">{{ a.titulo }}</span>
                  <span class="text-xs text-slate-600">{{ a.creado_en | fecha: 'fechaHora' }}</span>
                </span>
                @if (!a.leido) { <span class="mt-2 h-2 w-2 shrink-0 rounded-full bg-marca-600" aria-label="Sin leer"></span> }
              </button>
            </li>
          } @empty {
            <li class="px-3 py-6 text-center text-sm text-slate-600">{{ cargando() ? 'Cargando…' : 'No tienes avisos.' }}</li>
          }
        </ul>
      </div>
    }
  `,
})
export class CampanaAvisosComponent {
  protected readonly avisos = inject(AvisosService);
  private readonly router = inject(Router);
  private readonly notificaciones = inject(NotificacionesService);
  private readonly elemento = inject(ElementRef<HTMLElement>);

  protected readonly icono = ICONO_AVISO;
  protected readonly abierto = signal(false);
  protected readonly cargando = signal(false);
  protected readonly lista = signal<Aviso[]>([]);

  constructor() {
    this.avisos.iniciar(inject(DestroyRef));
  }

  @HostListener('document:click', ['$event'])
  protected alClicFuera(e: MouseEvent): void {
    if (this.abierto() && !this.elemento.nativeElement.contains(e.target as Node)) this.abierto.set(false);
  }

  @HostListener('document:keydown.escape')
  protected alEscape(): void {
    this.abierto.set(false);
  }

  protected async alternar(): Promise<void> {
    this.abierto.update((a) => !a);
    if (!this.abierto()) return;
    this.cargando.set(true);
    try {
      this.lista.set(await this.avisos.listar());
      await this.avisos.refrescar();
    } catch (e) {
      this.notificaciones.error(e, 'No se cargaron los avisos');
    } finally {
      this.cargando.set(false);
    }
  }

  protected async abrir(a: Aviso): Promise<void> {
    this.abierto.set(false);
    if (!a.leido) {
      this.lista.update((l) => l.map((x) => (x.id === a.id ? { ...x, leido: true } : x)));
      void this.avisos.marcarLeido(a.id).catch(() => undefined);
    }
    const destino = destinoAviso(a);
    if (destino) await this.router.navigateByUrl(destino);
  }

  protected async leerTodos(): Promise<void> {
    try {
      await this.avisos.leerTodos();
      this.lista.update((l) => l.map((x) => ({ ...x, leido: true })));
    } catch (e) {
      this.notificaciones.error(e, 'No se marcaron los avisos');
    }
  }
}
