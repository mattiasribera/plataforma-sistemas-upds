import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { EstadoChipComponent } from '../../compartido/estado-chip.component';
import { AccionFila } from '../../compartido/acciones-fila';
import { AccionesFilaComponent } from '../../compartido/acciones-fila.component';
import { IconoComponent } from '../../compartido/icono.component';
import { AuthService } from '../../core/auth.service';
import { ChecklistItem, ChecklistService, TipoChecklist } from '../../core/checklist.service';
import { ConfirmacionService } from '../../core/confirmacion.service';
import { NotificacionesService } from '../../core/notificaciones.service';

/** Item being written (new or edited) */
interface Borrador {
  id: number | null;
  tipo: TipoChecklist;
  texto: string;
  ayuda: string;
  orden: number;
}

const TIPOS: { valor: TipoChecklist; texto: string; ayuda: string }[] = [
  { valor: 'apertura', texto: 'Apertura del laboratorio', ayuda: 'Se revisa al abrir el lab, antes de la primera clase.' },
  { valor: 'cierre', texto: 'Cierre del laboratorio', ayuda: 'Se revisa al cerrar el lab, después de la última clase.' },
];

/**
 * Configuración › Checklist de laboratorio: the points the auxiliares answer
 * when they open or close a lab. Jefe and Encargado add, edit, reorder,
 * deactivate or delete them; answers already given keep their text.
 */
@Component({
  selector: 'app-checklist-items',
  imports: [NgTemplateOutlet, FormsModule, EstadoChipComponent, IconoComponent, AccionesFilaComponent],
  template: `
    <div class="grid gap-4 lg:grid-cols-2">
      @for (t of tipos; track t.valor) {
        <section class="tarjeta p-4" [attr.aria-labelledby]="'ck-' + t.valor">
          <h2 [id]="'ck-' + t.valor" class="font-semibold">{{ t.texto }}</h2>
          <p class="mb-3 text-sm text-slate-600">{{ t.ayuda }}</p>
          <ul class="divide-y divide-slate-100">
            @for (item of porTipo()[t.valor]; track item.id) {
              <li class="py-2">
                @if (borrador()?.id === item.id) {
                  <ng-container *ngTemplateOutlet="formulario" />
                } @else {
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="w-8 text-xs text-slate-600 tabular-nums">{{ item.orden }}</span>
                    <div class="min-w-0 flex-1">
                      <p class="text-sm font-medium" [class.text-slate-600]="!item.activo">{{ item.texto }}</p>
                      @if (item.ayuda) { <p class="text-xs text-slate-600">{{ item.ayuda }}</p> }
                    </div>
                    @if (!item.activo) { <app-estado-chip estado="inactivo" /> }
                    @if (puedeEditar()) {
                      <app-acciones-fila [acciones]="item.activo ? accionesActivo : accionesInactivo" [nombre]="item.texto"
                                         (elegir)="$event === 'editar' ? editar(item) : $event === 'alternar' ? alternar(item) : eliminar(item)" />
                    }
                  </div>
                }
              </li>
            } @empty {
              <li class="py-3 text-sm text-slate-600">Sin puntos: el checklist no pedirá nada.</li>
            }
          </ul>
          @if (puedeEditar()) {
            @if (borrador()?.id === null && borrador()?.tipo === t.valor) {
              <div class="mt-2"><ng-container *ngTemplateOutlet="formulario" /></div>
            } @else {
              <button type="button" class="btn-secundario mt-3 min-h-11" (click)="nuevo(t.valor)">
                <app-icono nombre="agregar" [tamano]="16" /> Agregar punto
              </button>
            }
          }
        </section>
      }
    </div>

    <ng-template #formulario>
      @if (borrador(); as b) {
        <form class="grid gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-[1fr_6rem]" (ngSubmit)="guardar()">
          <div>
            <label class="etiqueta" for="ck-texto">Punto *</label>
            <input id="ck-texto" class="campo" maxlength="120" required [(ngModel)]="b.texto" name="texto" placeholder="Ej: Proyector apagado">
          </div>
          <div>
            <label class="etiqueta" for="ck-orden">Orden</label>
            <input id="ck-orden" class="campo" type="number" min="0" [(ngModel)]="b.orden" name="orden">
          </div>
          <div class="sm:col-span-2">
            <label class="etiqueta" for="ck-ayuda">Ayuda (opcional)</label>
            <input id="ck-ayuda" class="campo" maxlength="300" [(ngModel)]="b.ayuda" name="ayuda" placeholder="Qué revisar exactamente">
          </div>
          <div class="flex gap-2 sm:col-span-2">
            <button type="submit" class="btn-primario min-h-11" [disabled]="guardando()">{{ guardando() ? 'Guardando…' : 'Guardar' }}</button>
            <button type="button" class="btn-secundario min-h-11" (click)="borrador.set(null)">Cancelar</button>
          </div>
        </form>
      }
    </ng-template>
  `,
})
export class ChecklistItemsComponent implements OnInit {
  protected readonly accionesActivo: AccionFila[] = [
    { clave: 'editar', texto: 'Editar', icono: 'editar' },
    { clave: 'alternar', texto: 'Desactivar', icono: 'suspender' },
    { clave: 'eliminar', texto: 'Eliminar', icono: 'eliminar', peligro: true },
  ];
  protected readonly accionesInactivo: AccionFila[] = [
    { clave: 'editar', texto: 'Editar', icono: 'editar' },
    { clave: 'alternar', texto: 'Activar', icono: 'restaurar' },
    { clave: 'eliminar', texto: 'Eliminar', icono: 'eliminar', peligro: true },
  ];

  private readonly servicio = inject(ChecklistService);
  private readonly auth = inject(AuthService);
  private readonly notificaciones = inject(NotificacionesService);
  private readonly confirmacion = inject(ConfirmacionService);

  protected readonly tipos = TIPOS;
  protected readonly items = signal<ChecklistItem[]>([]);
  protected readonly borrador = signal<Borrador | null>(null);
  protected readonly guardando = signal(false);
  protected readonly puedeEditar = this.auth.puedeGestionarAuxiliares;

  protected readonly porTipo = computed(() => ({
    apertura: this.items().filter((i) => i.tipo === 'apertura'),
    cierre: this.items().filter((i) => i.tipo === 'cierre'),
  }));

  ngOnInit(): void {
    void this.cargar();
  }

  private async cargar(): Promise<void> {
    try {
      this.items.set(await this.servicio.items(undefined, true));
    } catch (e) {
      this.notificaciones.error(e, 'No se cargó el checklist');
    }
  }

  protected nuevo(tipo: TipoChecklist): void {
    const ultimo = Math.max(0, ...this.porTipo()[tipo].map((i) => i.orden));
    this.borrador.set({ id: null, tipo, texto: '', ayuda: '', orden: ultimo + 10 });
  }

  protected editar(item: ChecklistItem): void {
    this.borrador.set({ id: item.id, tipo: item.tipo, texto: item.texto, ayuda: item.ayuda ?? '', orden: item.orden });
  }

  protected async guardar(): Promise<void> {
    const b = this.borrador();
    if (!b) return;
    if (b.texto.trim().length < 2) {
      this.notificaciones.aviso('Escribe el punto a revisar.');
      return;
    }
    this.guardando.set(true);
    try {
      const datos = { texto: b.texto.trim(), ayuda: b.ayuda.trim() || null, orden: Number(b.orden) || 0 };
      if (b.id === null) await this.servicio.crearItem({ tipo: b.tipo, ...datos });
      else await this.servicio.actualizarItem(b.id, datos);
      this.borrador.set(null);
      this.notificaciones.exito('Checklist actualizado.');
      await this.cargar();
    } catch (e) {
      this.notificaciones.error(e, 'No se guardó el punto');
    } finally {
      this.guardando.set(false);
    }
  }

  protected async alternar(item: ChecklistItem): Promise<void> {
    try {
      await this.servicio.actualizarItem(item.id, { activo: !item.activo });
      await this.cargar();
    } catch (e) {
      this.notificaciones.error(e, 'No se cambió el punto');
    }
  }

  protected async eliminar(item: ChecklistItem): Promise<void> {
    const ok = await this.confirmacion.pedir({
      titulo: 'Eliminar punto del checklist',
      mensaje: `"${item.texto}" deja de pedirse. Los checklists ya guardados conservan su respuesta.`,
    });
    if (!ok) return;
    try {
      await this.servicio.eliminarItem(item.id);
      await this.cargar();
    } catch (e) {
      this.notificaciones.error(e, 'No se eliminó el punto');
    }
  }
}
