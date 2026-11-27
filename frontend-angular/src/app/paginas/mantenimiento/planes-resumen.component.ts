import { Component, effect, inject, input, output, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { EstadoChipComponent } from '../../compartido/estado-chip.component';
import { MantenimientoService, ObjetivoMantenimiento, PlanMantenimiento } from '../../core/mantenimiento.service';
import { ESTILOS_SEMAFORO, textoEstado } from './mantenimiento';
import { RegistrarMantenimientoComponent } from './registrar-mantenimiento.component';

/**
 * Compact status of the preventive plans of one lab or one office asset (lab panel, asset
 * ficha): semáforo, "Último hace X días · Próximo en Y días" and, with `editar`, Registrar.
 * Hidden while there is nothing to show and the reader cannot create plans.
 */
@Component({
  selector: 'app-planes-resumen',
  imports: [EstadoChipComponent, RouterLink, RegistrarMantenimientoComponent],
  template: `
    @if (planes().length || puedeEditar()) {
      <section class="tarjeta mt-4 p-4" [attr.aria-labelledby]="'pr-titulo-' + objetivo()">
        <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 [id]="'pr-titulo-' + objetivo()" class="text-sm font-semibold text-texto">Mantenimiento preventivo</h3>
          <a class="text-[13px] font-medium text-acento-texto hover:underline" routerLink="/mantenimiento"
             [queryParams]="planes().length ? { objetivo: objetivo() } : { objetivo: objetivo(), nuevo: destinoId() }">
            {{ planes().length ? 'Ver planes' : 'Crear plan' }}
          </a>
        </div>
        @if (planes().length) {
          <ul class="space-y-2">
            @for (p of planes(); track p.id) {
              <li class="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-superficie-2 px-3 py-2">
                <span class="min-w-0 flex-1">
                  <span class="block text-sm font-medium text-texto">{{ p.titulo }}</span>
                  <span class="block text-[13px] text-texto-2">{{ estado(p) }}</span>
                </span>
                @if (p.activo) { <app-estado-chip [estado]="p.semaforo" [mapa]="estilos" /> }
                @if (puedeEditar()) {
                  <button type="button" class="btn-secundario btn-sm" (click)="registrando.set(p)"
                          [attr.aria-label]="'Registrar mantenimiento: ' + p.titulo">Registrar</button>
                }
              </li>
            }
          </ul>
        } @else {
          <p class="text-[13px] text-texto-3">Sin planes. Crea uno para saber cuándo toca el próximo mantenimiento.</p>
        }
      </section>
      <app-registrar-mantenimiento [plan]="registrando()" (cerrar)="registrando.set(null)" (registrado)="alRegistrar()" />
    }
  `,
})
export class PlanesResumenComponent {
  private readonly servicio = inject(MantenimientoService);

  readonly objetivo = input.required<ObjetivoMantenimiento>();
  /** Lab (ambiente) or asset id */
  readonly destinoId = input<number | null | undefined>(null);
  readonly puedeEditar = input(false);
  /** A registro was added (the asset ficha reloads its timeline) */
  readonly registrado = output<void>();

  protected readonly planes = signal<PlanMantenimiento[]>([]);
  protected readonly registrando = signal<PlanMantenimiento | null>(null);
  protected readonly estilos = ESTILOS_SEMAFORO;
  protected readonly estado = textoEstado;

  constructor() {
    effect(() => {
      const id = this.destinoId();
      const objetivo = this.objetivo();
      untracked(() => void this.cargar(objetivo, id));
    });
  }

  private async cargar(objetivo: ObjetivoMantenimiento, id: number | null | undefined): Promise<void> {
    if (!id) return this.planes.set([]);
    try {
      const filtro = objetivo === 'laboratorio' ? { ambienteId: id } : { activoId: id };
      this.planes.set(await this.servicio.listar({ objetivo, ...filtro }));
    } catch {
      // Without permission or offline the card just stays empty
      this.planes.set([]);
    }
  }

  protected alRegistrar(): void {
    this.registrando.set(null);
    this.registrado.emit();
    void this.cargar(this.objetivo(), this.destinoId());
  }
}
