import { Component, effect, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { BotonGuardarDirective } from '../../compartido/boton-guardar.directive';
import { confirmarGuardado } from '../../compartido/guardado';
import { ModalComponent } from '../../compartido/modal.component';
import { MantenimientoService, PlanMantenimiento } from '../../core/mantenimiento.service';
import { NotificacionesService } from '../../core/notificaciones.service';
import { codigoDestino } from './mantenimiento';

/**
 * "Registrar mantenimiento" dialog: records that the plan was done now (optional notes) and
 * moves its due date. Used by the Mantenimiento page, the lab panel and the asset ficha.
 */
@Component({
  selector: 'app-registrar-mantenimiento',
  imports: [FormsModule, ModalComponent, BotonGuardarDirective],
  template: `
    <app-modal [abierto]="!!plan()" titulo="Registrar mantenimiento" ancho="sm" (cerrar)="cerrar.emit()">
      @if (plan(); as p) {
        <form id="form-registro-mant" class="space-y-3" (ngSubmit)="registrar(p)">
          <p class="text-sm text-texto-2">
            <span class="font-medium text-texto">{{ p.titulo }}</span> en <span class="font-mono">{{ codigo(p) }}</span>.
            Queda registrado con la fecha y hora de ahora y el próximo vence en {{ p.frecuencia_dias }} días.
          </p>
          <div>
            <label class="etiqueta" for="rm-notas">Notas</label>
            <textarea id="rm-notas" class="campo" rows="3" maxlength="500" [(ngModel)]="notas" name="notas"
                      placeholder="Ej: Se limpió el cabezal, se cambió el filtro"></textarea>
          </div>
        </form>
      }
      <ng-container pie>
        <button class="btn-secundario" type="button" (click)="cerrar.emit()">Cancelar</button>
        <button class="btn-primario" type="submit" form="form-registro-mant" [disabled]="guardando()"
                [appBotonGuardar]="guardando()" [guardado]="guardado()">Registrar</button>
      </ng-container>
    </app-modal>
  `,
})
export class RegistrarMantenimientoComponent {
  private readonly servicio = inject(MantenimientoService);
  private readonly notificaciones = inject(NotificacionesService);

  /** Plan to register; null keeps the dialog closed */
  readonly plan = input<PlanMantenimiento | null>(null);
  readonly cerrar = output<void>();
  /** After a successful registro (the caller reloads) */
  readonly registrado = output<void>();

  protected notas = '';
  protected readonly guardando = signal(false);
  protected readonly guardado = signal(false);
  protected readonly codigo = codigoDestino;

  constructor() {
    effect(() => {
      if (this.plan()) this.notas = '';
    });
  }

  protected async registrar(plan: PlanMantenimiento): Promise<void> {
    this.guardando.set(true);
    try {
      await this.servicio.registrar(plan.id, this.notas.trim() || null);
      this.notificaciones.exito('Mantenimiento registrado.');
      await confirmarGuardado(this.guardado);
      this.registrado.emit();
    } catch (e) {
      this.notificaciones.error(e, 'No se registró el mantenimiento');
    } finally {
      this.guardando.set(false);
    }
  }
}
