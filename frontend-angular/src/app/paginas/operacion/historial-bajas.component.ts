import { Component, inject, signal } from '@angular/core';
import { EstadoChipComponent, EstiloEstado } from '../../compartido/estado-chip.component';
import { EstadoVacioComponent } from '../../compartido/estado-vacio.component';
import { FechaPipe } from '../../compartido/fecha.pipe';
import { IconoComponent } from '../../compartido/icono.component';
import { ModalComponent } from '../../compartido/modal.component';
import { EstadoBaja, SolicitudBaja } from '../../core/modelos';
import { OperacionService } from '../../core/operacion.service';

type FiltroBaja = EstadoBaja | 'todas';

const FILTROS: readonly { valor: FiltroBaja; texto: string }[] = [
  { valor: 'pendiente', texto: 'Pendientes' },
  { valor: 'aprobada', texto: 'Aprobadas' },
  { valor: 'rechazada', texto: 'Rechazadas' },
  { valor: 'todas', texto: 'Todas' },
];

const ESTILOS: Record<EstadoBaja, EstiloEstado> = {
  pendiente: { etiqueta: 'Pendiente', tono: 'aviso' },
  aprobada: { etiqueta: 'De baja', tono: 'error' },
  rechazada: { etiqueta: 'Rechazada', tono: 'neutro' },
};

/**
 * "Historial de bajas" of the lab attentions (button + modal): baja requests by state
 * (pendientes / aprobadas / rechazadas / todas) with when they were decided and why.
 */
@Component({
  selector: 'app-historial-bajas',
  imports: [EstadoChipComponent, EstadoVacioComponent, FechaPipe, IconoComponent, ModalComponent],
  template: `
    <button type="button" class="btn-secundario btn-sm" (click)="abrir()">
      <app-icono nombre="historial" [tamano]="15" /> Historial de bajas
    </button>

    <app-modal [abierto]="abierto()" titulo="Solicitudes de baja" ancho="lg" (cerrar)="abierto.set(false)">
      <div class="mb-3 flex rounded-lg bg-superficie-3 p-0.5 sm:w-fit" role="group" aria-label="Estado">
        @for (f of filtros; track f.valor) {
          <button type="button" class="toque flex-1 rounded-md px-3 py-1 text-sm font-medium transition" [attr.aria-pressed]="estado() === f.valor"
                  [class]="estado() === f.valor ? 'bg-superficie text-acento-texto shadow-sombra-1' : 'text-texto-2'"
                  (click)="elegir(f.valor)">{{ f.texto }}</button>
        }
      </div>
      @if (error()) {
        <p class="mb-3 text-sm text-critico-texto" role="alert">No se cargaron las solicitudes: {{ error() }}</p>
      }
      <ol class="space-y-2" [attr.aria-busy]="cargando()">
        @for (s of items(); track s.id) {
          <li class="tarjeta p-3 text-sm">
            <div class="flex flex-wrap items-center gap-2">
              <span class="font-mono font-semibold text-texto">{{ s.pc?.etiqueta ?? 'PC #' + s.pc_id }}</span>
              @if (s.pc?.ambiente?.codigo) { <span class="text-texto-3">{{ s.pc?.ambiente?.codigo }}</span> }
              <app-estado-chip class="ml-auto" [estado]="s.estado" [mapa]="estilos" />
            </div>
            <p class="mt-1 text-texto-2">{{ s.motivo }}</p>
            <p class="mt-1 text-xs text-texto-3">
              Pedida{{ s.autor?.nombre_completo ? ' por ' + s.autor?.nombre_completo : '' }} · {{ s.solicitado_en | fecha: 'fechaHora' }}
              @if (s.resuelto_en) { · {{ s.estado === 'aprobada' ? 'Aprobada' : 'Rechazada' }} {{ s.resuelto_en | fecha: 'fechaHora' }} }
            </p>
            @if (s.respuesta) { <p class="mt-1 text-sm text-texto">Motivo del rechazo: {{ s.respuesta }}</p> }
          </li>
        } @empty {
          @if (!cargando() && !error()) {
            <app-estado-vacio titulo="No hay solicitudes en este estado" />
          }
        }
      </ol>
      <ng-container pie><button class="btn-secundario" (click)="abierto.set(false)">Cerrar</button></ng-container>
    </app-modal>
  `,
})
export class HistorialBajasComponent {
  private readonly operacion = inject(OperacionService);

  protected readonly filtros = FILTROS;
  protected readonly estilos = ESTILOS;
  protected readonly abierto = signal(false);
  protected readonly estado = signal<FiltroBaja>('aprobada');
  protected readonly items = signal<SolicitudBaja[]>([]);
  protected readonly cargando = signal(false);
  protected readonly error = signal('');
  private pedido = 0;

  protected abrir(): void {
    this.abierto.set(true);
    void this.cargar();
  }

  protected elegir(estado: FiltroBaja): void {
    this.estado.set(estado);
    void this.cargar();
  }

  private async cargar(): Promise<void> {
    const pedido = ++this.pedido;
    this.cargando.set(true);
    this.items.set([]);
    try {
      const lista = await this.operacion.solicitudesBaja(this.estado());
      if (pedido !== this.pedido) return;
      this.items.set(lista);
      this.error.set('');
    } catch (e) {
      if (pedido === this.pedido) this.error.set(e instanceof Error ? e.message : String(e));
    } finally {
      if (pedido === this.pedido) this.cargando.set(false);
    }
  }
}
