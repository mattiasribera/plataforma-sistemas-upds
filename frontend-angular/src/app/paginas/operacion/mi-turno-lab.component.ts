import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { EstadoChipComponent } from '../../compartido/estado-chip.component';
import { IconoComponent } from '../../compartido/icono.component';
import { BloqueLab, TicketLabHoy } from '../../core/mi-turno.service';

/**
 * One laboratory of "Mi turno" (presentational, quiet E2 card): what runs now and next, the
 * apertura / cierre of this turno with its checklist result, and the direct actions. The things
 * to review (PCs, bajas, objects) live in "Pendientes y avisos"; the card only counts
 * them. Phone first: 44px targets.
 */
@Component({
  selector: 'app-mi-turno-lab',
  imports: [RouterLink, EstadoChipComponent, IconoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    @let b = bloque();
    <article class="flex h-full flex-col rounded-tarjeta bg-superficie shadow-sombra-1" [attr.aria-labelledby]="'lab-' + b.id">
      <header class="flex items-start gap-3 px-4 pt-4">
        <div class="min-w-0 flex-1">
          <h3 [id]="'lab-' + b.id" class="font-mono text-[15px] font-semibold text-texto">{{ b.codigo }}</h3>
          @if (b.nombre) { <p class="truncate text-[13px] text-texto-2">{{ b.nombre }}</p> }
        </div>
        @if (b.estado !== 'activo') { <app-estado-chip [estado]="b.estado" /> }
        @if (pendientes() > 0) {
          <span class="chip bg-atencion-fondo text-atencion-texto" [title]="pendientes() + ' cosas por revisar'">
            <app-icono nombre="alerta" [tamano]="12" /> <span class="font-mono">{{ pendientes() }}</span> por revisar
          </span>
        }
      </header>

      <div class="flex-1 space-y-2.5 px-4 py-3 text-sm">
        <div class="rounded-control bg-superficie-2 px-3 py-2.5">
          @if (b.clase_actual; as c) {
            <p class="truncate font-semibold text-texto">{{ c.titulo }}</p>
            <p class="text-[12.5px] text-texto-3">En clase · <span class="font-mono">{{ c.hora_inicio }}–{{ c.hora_fin }}</span></p>
          } @else if (b.proxima_clase; as c) {
            <p class="font-semibold text-texto">Libre hasta las <span class="font-mono">{{ c.hora_inicio }}</span></p>
            <p class="truncate text-[12.5px] text-texto-3">Después: {{ c.titulo }}</p>
          } @else {
            <p class="font-semibold text-texto">Libre el resto del día</p>
            <p class="text-[12.5px] text-texto-3">Sin clases más tarde</p>
          }
        </div>

        <div class="grid grid-cols-2 gap-2">
          @if (b.apertura; as a) {
            <div class="flex min-h-11 flex-col justify-center rounded-control bg-ok-fondo px-3 text-ok-texto">
              <p class="flex items-center gap-1.5 font-medium"><app-icono nombre="ok" [tamano]="16" /> Abierto <span class="font-mono">{{ a.hora }}</span></p>
              <p class="text-xs" [class]="a.checklist?.problemas ? 'font-semibold text-critico-texto' : ''">{{ textoChecklist(a.checklist) }}</p>
            </div>
          } @else {
            <a class="btn-secundario min-h-11 justify-center" [routerLink]="['/atenciones']"
               [queryParams]="{ lab: b.id, nuevo: 1, tipo: 'apertura_lab' }">
              <app-icono nombre="abrirLab" [tamano]="16" /> Abrir lab
            </a>
          }
          @if (b.cierre_lab; as c) {
            <div class="flex min-h-11 flex-col justify-center rounded-control bg-ok-fondo px-3 text-ok-texto">
              <p class="flex items-center gap-1.5 font-medium"><app-icono nombre="ok" [tamano]="16" /> Cerrado <span class="font-mono">{{ c.hora }}</span></p>
              <p class="text-xs" [class]="c.checklist?.problemas ? 'font-semibold text-critico-texto' : ''">{{ textoChecklist(c.checklist) }}</p>
            </div>
          } @else {
            <a class="btn-secundario min-h-11 justify-center" [routerLink]="['/atenciones']"
               [queryParams]="{ lab: b.id, nuevo: 1, tipo: 'cierre_lab' }">
              <app-icono nombre="cerrarLab" [tamano]="16" /> Cerrar lab
            </a>
          }
        </div>
      </div>

      <footer class="flex gap-2 border-t border-borde px-4 py-2.5">
        <a class="btn-fantasma min-h-11 flex-1 justify-center" [routerLink]="['/atenciones']" [queryParams]="{ lab: b.id, nuevo: 1 }">
          <app-icono nombre="agregar" [tamano]="16" /> Nueva atención
        </a>
      </footer>
    </article>
  `,
})
export class MiTurnoLabComponent {
  readonly bloque = input.required<BloqueLab>();

  /** Things that need someone: PCs out of service, baja requests and objects in custody */
  protected readonly pendientes = computed(() => pendientesDe(this.bloque()));

  /** "Checklist: todo bien" / "Checklist: 2 problemas" / "Sin checklist" */
  protected textoChecklist(c: TicketLabHoy['checklist']): string {
    if (!c) return 'Sin checklist';
    if (!c.problemas) return 'Checklist: todo bien';
    return `Checklist: ${c.problemas} ${c.problemas === 1 ? 'problema' : 'problemas'}`;
  }
}

/** Things to review in a lab: PCs out of service, baja requests and objects in custody */
export function pendientesDe(b: BloqueLab): number {
  return b.pcs_no_operativas.length + b.bajas_pendientes.length + b.objetos_en_custodia.length;
}
