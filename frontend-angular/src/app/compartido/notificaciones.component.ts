import { Component, computed, inject } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { NotificacionesService } from '../core/notificaciones.service';
import { IconoComponent } from './icono.component';

/**
 * Pila de notificaciones flotantes (esquina inferior derecha).
 * Errors stay until closed (WCAG 2.2.1); the rest close by themselves.
 */
@Component({
  selector: 'app-notificaciones',
  imports: [IconoComponent, NgTemplateOutlet],
  template: `
    <!-- Two live regions that exist before any toast, so the first message is announced:
         errors assertively (role="alert"), the rest politely (role="status"). Not nested, so nothing is read twice. -->
    <ng-template #aviso let-n>
      <div class="pointer-events-auto flex gap-3 rounded-xl border p-3 text-sm shadow-lg" animate.enter="entra-aviso" animate.leave="sale-aviso"
           [class]="estilos[n.tipo]">
        <app-icono [nombre]="iconos[n.tipo]" [tamano]="18" aria-hidden="true" />
        <div class="flex-1">
          <p class="font-medium">{{ n.mensaje }}</p>
          @if (n.detalle) { <p class="mt-1 text-xs opacity-80">{{ n.detalle }}</p> }
        </div>
        @if (n.accion; as accion) {
          <button type="button" class="btn-primario btn-sm self-center" (click)="servicio.cerrar(n.id); accion.ejecutar()">{{ accion.texto }}</button>
        }
        <button type="button" class="opacity-60 hover:opacity-100" (click)="servicio.cerrar(n.id)" aria-label="Cerrar notificación" title="Cerrar">
          <app-icono nombre="cerrar" [tamano]="15" aria-hidden="true" />
        </button>
      </div>
    </ng-template>
    <div class="pointer-events-none fixed right-4 bottom-4 z-[100] flex w-full max-w-sm flex-col">
      <div role="status" aria-live="polite" class="flex flex-col gap-2">
        @for (n of informativas(); track n.id) { <ng-container [ngTemplateOutlet]="aviso" [ngTemplateOutletContext]="{ $implicit: n }" /> }
      </div>
      <div role="alert" class="flex flex-col gap-2" [class.mt-2]="informativas().length && errores().length">
        @for (n of errores(); track n.id) { <ng-container [ngTemplateOutlet]="aviso" [ngTemplateOutletContext]="{ $implicit: n }" /> }
      </div>
    </div>
  `,
})
export class NotificacionesComponent {
  protected readonly servicio = inject(NotificacionesService);

  /** Success, info and warning toasts (announced politely) */
  protected readonly informativas = computed(() => this.servicio.lista().filter((n) => n.tipo !== 'error'));
  /** Error toasts (announced at once) */
  protected readonly errores = computed(() => this.servicio.lista().filter((n) => n.tipo === 'error'));

  /** Colores por tipo */
  protected readonly estilos: Record<string, string> = {
    exito: 'border-emerald-200 bg-emerald-50 text-emerald-900',
    error: 'border-red-200 bg-red-50 text-red-900',
    aviso: 'border-amber-200 bg-amber-50 text-amber-900',
    info: 'border-sky-200 bg-sky-50 text-sky-900',
  };
  /** Íconos por tipo */
  protected readonly iconos: Record<string, string> = { exito: 'ok', error: 'alerta', aviso: 'info', info: 'info' };
}
