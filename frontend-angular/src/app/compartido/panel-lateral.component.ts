import { Component, computed, effect, ElementRef, HostListener, inject, OnDestroy, untracked, viewChild } from '@angular/core';
import { A11yModule } from '@angular/cdk/a11y';
import { ConfirmacionService } from '../core/confirmacion.service';
import { PanelesService } from '../core/paneles.service';
import { AsignacionFormComponent } from '../paginas/asignaciones/asignacion-form.component';
import { CesionFormComponent } from '../paginas/cesiones/cesion-form.component';
import { LaboratorioDetalleComponent } from '../paginas/panel/laboratorio-detalle.component';
import { ReservaFormComponent } from '../paginas/reservas/reserva-form.component';

/**
 * Contenedor de los paneles laterales (se desliza desde la derecha).
 * Muestra el panel de arriba de la pila: laboratorio, asignación, cesión o reserva.
 *
 * It is a modal dialog: named by the child's title (`#panel-lateral-titulo`), focus moves
 * inside on open, Tab stays inside (cdkTrapFocus) and focus returns to the opener on close.
 */
@Component({
  selector: 'app-panel-lateral',
  imports: [A11yModule, AsignacionFormComponent, CesionFormComponent, ReservaFormComponent, LaboratorioDetalleComponent],
  template: `
    @if (paneles.actual(); as p) {
      <div class="fixed inset-0 z-40 bg-black/40 backdrop-blur-[1px]" animate.enter="entra-fundido" animate.leave="sale-fundido" (click)="cerrarDesdeFuera()"></div>
      <aside #cuadro animate.enter="entra-panel" animate.leave="sale-panel" class="fixed inset-y-0 right-0 z-40 flex w-full flex-col bg-superficie shadow-2xl outline-none" [class]="ancho()"
             role="dialog" aria-modal="true" aria-labelledby="panel-lateral-titulo" tabindex="-1" cdkTrapFocus>
        @if (paneles.pila().length > 1) {
          <button class="absolute top-0 left-0 z-10 -translate-x-full rounded-l-lg bg-superficie px-2 py-1 text-xs text-slate-600 shadow"
                  (click)="paneles.cerrar()">← Volver</button>
        }
        <!-- La clave fuerza a recrear el componente al cambiar de panel -->
        @for (panel of [p]; track paneles.pila().length) {
          @switch (panel.tipo) {
            @case ('laboratorio') {
              @if (panel.tipo === 'laboratorio') { <app-laboratorio-detalle class="h-full" [ambienteId]="panel.ambienteId" [fecha]="panel.fecha" [pestanaInicial]="panel.pestana ?? 'horario'" /> }
            }
            @case ('asignacion') {
              @if (panel.tipo === 'asignacion') { <app-asignacion-form class="h-full" [id]="panel.id" [prellenado]="panel.prellenado" /> }
            }
            @case ('reserva') {
              @if (panel.tipo === 'reserva') { <app-reserva-form class="h-full" [id]="panel.id" [prellenado]="panel.prellenado" /> }
            }
            @case ('cesion') {
              @if (panel.tipo === 'cesion') {
                <app-cesion-form class="h-full" [id]="panel.id" [asignacionInicial]="panel.asignacionId"
                                 [horarioInicial]="panel.horarioId" [fechaInicial]="panel.fecha" />
              }
            }
          }
        }
      </aside>
    }
  `,
})
export class PanelLateralComponent implements OnDestroy {
  protected readonly paneles = inject(PanelesService);
  private readonly confirmacion = inject(ConfirmacionService);

  private readonly cuadro = viewChild<ElementRef<HTMLElement>>('cuadro');
  /** Where the focus was before opening, to give it back on close */
  private focoAnterior: HTMLElement | null = null;
  private abierto = false;

  constructor() {
    // Same focus handling as app-modal: in on open, back to the opener on close
    effect(() => {
      const elemento = this.cuadro()?.nativeElement;
      untracked(() => (elemento ? this.alAbrir(elemento) : this.alCerrar()));
    });
  }

  ngOnDestroy(): void {
    this.alCerrar();
  }

  private alAbrir(elemento: HTMLElement): void {
    if (this.abierto) return;
    this.abierto = true;
    const activo = document.activeElement as HTMLElement | null;
    this.focoAnterior = activo && !elemento.contains(activo) ? activo : null;
    // The panel itself (tabindex="-1"): its title is announced and the next Tab enters the form.
    // Not the first field: some fields open a dropdown on focus (app-buscador).
    setTimeout(() => {
      if (!elemento.contains(document.activeElement)) elemento.focus({ preventScroll: true });
    });
  }

  private alCerrar(): void {
    if (!this.abierto) return;
    this.abierto = false;
    const anterior = this.focoAnterior;
    this.focoAnterior = null;
    if (anterior?.isConnected) setTimeout(() => anterior.focus({ preventScroll: true }));
  }

  /** Ancho según el tipo de panel */
  protected readonly ancho = computed(() => (this.paneles.actual()?.tipo === 'cesion' ? 'max-w-4xl' : 'max-w-5xl'));

  /** Escape closes the top panel (unless a modal or a confirmation is on top) */
  @HostListener('document:keydown.escape', ['$event'])
  protected alPresionarEscape(evento: Event): void {
    if (evento.defaultPrevented || !this.paneles.actual() || document.querySelector('app-modal .fixed') || this.confirmacion.actual()) return;
    void this.cerrarDesdeFuera();
  }

  /**
   * Click outside or Escape: the lab detail closes; a form (asignar, evento,
   * cesión) asks first, so what was typed is not lost.
   */
  protected async cerrarDesdeFuera(): Promise<void> {
    if (this.paneles.actual()?.tipo !== 'laboratorio') {
      const salir = await this.confirmacion.pedir({ titulo: '¿Cerrar sin guardar?', mensaje: 'Se perderá lo que llenaste en este formulario.',
        aceptar: 'Sí, cerrar', peligro: false });
      if (!salir) return;
    }
    this.paneles.cerrar();
  }
}
