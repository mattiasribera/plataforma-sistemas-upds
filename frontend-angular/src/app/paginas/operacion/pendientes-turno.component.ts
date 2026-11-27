import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { IconoComponent } from '../../compartido/icono.component';
import { rutaFichaPc } from '../../core/ficha-pc';
import { BloqueLab } from '../../core/mi-turno.service';
import { pendientesDe } from './mi-turno-lab.component';

/** Rows shown before "Ver todo" */
const VISIBLES = 6;

type Fila =
  | { clave: string; tipo: 'pc'; icono: string; titulo: string; detalle: string; ruta: string[] }
  | { clave: string; tipo: 'objeto'; icono: string; titulo: string; detalle: string; ruta: string };

const ESTADO_PC: Record<string, string> = { inactiva: 'Inactiva', mantenimiento: 'En mantenimiento' };

/**
 * "Pendientes y avisos" of Mi turno (presentational): every PC out of service and baja request
 * (to its ficha) and objects in custody (to Objetos perdidos), from `GET /mi-turno`.
 */
@Component({
  selector: 'app-pendientes-turno',
  imports: [NgTemplateOutlet, RouterLink, IconoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <section class="rounded-tarjeta bg-superficie p-4 shadow-sombra-1 sm:p-5" aria-labelledby="pendientes-turno-titulo">
      <div class="mb-2 flex items-baseline gap-3">
        <h2 id="pendientes-turno-titulo" class="font-titulo text-[17px] font-bold text-texto">Pendientes y avisos</h2>
        <span class="ml-auto text-[13px] text-texto-3"><span class="font-mono">{{ porRevisar() }}</span> por revisar</span>
      </div>
      @if (filas().length) {
        <ul class="-mx-2 grid gap-0.5">
          @for (f of visibles(); track f.clave) {
            <li>
              @switch (f.tipo) {
                @case ('pc') {
                  <a class="grid min-h-12 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-control px-2 py-2 hover:bg-superficie-2" [routerLink]="f.ruta">
                    <ng-container *ngTemplateOutlet="cuerpo; context: { $implicit: f }" />
                    <app-icono nombre="siguiente" [tamano]="16" class="text-texto-3" />
                  </a>
                }
                @case ('objeto') {
                  <a class="grid min-h-12 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-control px-2 py-2 hover:bg-superficie-2" [routerLink]="f.ruta">
                    <ng-container *ngTemplateOutlet="cuerpo; context: { $implicit: f }" />
                    <app-icono nombre="siguiente" [tamano]="16" class="text-texto-3" />
                  </a>
                }
              }
            </li>
          }
        </ul>
        @if (filas().length > limite) {
          <button type="button" class="btn-fantasma btn-sm mt-1 min-h-10" (click)="todo.set(!todo())" [attr.aria-expanded]="todo()">
            {{ todo() ? 'Ver menos' : 'Ver todo (' + filas().length + ')' }}
          </button>
        }
      } @else {
        <p class="flex items-center gap-2 py-2 text-sm text-texto-2"><app-icono nombre="ok" [tamano]="18" class="text-ok-texto" /> Nada pendiente en los laboratorios.</p>
      }
    </section>

    <ng-template #cuerpo let-f>
      <span class="grid h-[34px] w-[34px] place-items-center rounded-[10px] bg-superficie-3 text-texto-2"><app-icono [nombre]="f.icono" [tamano]="17" /></span>
      <span class="min-w-0">
        <b class="block truncate text-[14px] font-semibold text-texto" [class.font-mono]="f.tipo === 'pc'">{{ f.titulo }}</b>
        <small class="block truncate text-[12.5px] text-texto-3">{{ f.detalle }}</small>
      </span>
    </ng-template>
  `,
})
export class PendientesTurnoComponent {
  readonly labs = input.required<readonly BloqueLab[]>();

  protected readonly limite = VISIBLES;
  protected readonly todo = signal(false);

  protected readonly filas = computed<Fila[]>(() => {
    const filas: Fila[] = [];
    for (const l of this.labs()) {
      for (const pc of l.pcs_no_operativas) {
        filas.push({ clave: `pc-${pc.id}`, tipo: 'pc', icono: 'equipo', titulo: `${pc.etiqueta} · ${l.codigo}`,
          detalle: ESTADO_PC[pc.estado] ?? pc.estado, ruta: rutaFichaPc(l.codigo, pc.id) });
      }
      for (const s of l.bajas_pendientes) {
        filas.push({ clave: `baja-${s.id}`, tipo: 'pc', icono: 'alerta', titulo: `Baja de ${s.etiqueta} · ${l.codigo}`,
          detalle: s.motivo, ruta: rutaFichaPc(l.codigo, s.pc_id) });
      }
      if (l.objetos_en_custodia.length) {
        const vencidos = l.objetos_en_custodia.filter((o) => o.vencido).length;
        filas.push({ clave: `obj-${l.id}`, tipo: 'objeto', icono: 'objeto', titulo: `Objetos en custodia · ${l.codigo}`,
          detalle: l.objetos_en_custodia.map((o) => o.nombre).join(', ') + (vencidos ? ` · ${vencidos} con más de 90 días` : ''), ruta: '/objetos-perdidos' });
      }
    }
    return filas;
  });

  protected readonly porRevisar = computed(() => this.labs().reduce((n, l) => n + pendientesDe(l), 0));
  protected readonly visibles = computed(() => (this.todo() ? this.filas() : this.filas().slice(0, VISIBLES)));
}
