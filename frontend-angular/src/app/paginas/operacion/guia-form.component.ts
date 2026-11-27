import { Component, computed, input, model, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IconoComponent } from '../../compartido/icono.component';
import { CATEGORIAS_GUIA, CategoriaGuia } from '../../core/guias.service';
import { alternarId } from '../../core/guias-sugeridas';
import { FallaPc } from '../../core/modelos';
import { CATEGORIAS_SOPORTE } from '../../core/soporte.service';
import { CATEGORIAS_FALLA } from '../../core/tickets';

/** Guide being written: steps as an editable list, tags as one comma-separated text */
export interface BorradorGuia {
  id: number | null;
  titulo: string;
  problema: string;
  categoria: CategoriaGuia;
  pasos: string[];
  tags: string;
  activo: boolean;
  /** PC fallas it helps with (B3): the lab forms suggest it when they are marked */
  fallas_ids: number[];
  /** Soporte categories it helps with (B3) */
  categorias_soporte: string[];
}

/**
 * Guide form (presentational): title, symptom, category, ordered steps (add,
 * move, remove), tags and the links that make it suggested (PC fallas, Soporte
 * categories). Photos are added once the guide exists: the
 * container shows them under this form and emits uploads.
 */
@Component({
  selector: 'app-guia-form',
  imports: [FormsModule, IconoComponent],
  template: `
    @let b = borrador();
    <form id="form-guia" class="space-y-3" (ngSubmit)="guardar.emit()">
      <div>
        <label class="etiqueta" for="g-titulo">Título *</label>
        <input id="g-titulo" class="campo" maxlength="120" required [(ngModel)]="b.titulo" name="titulo" placeholder="Ej: El proyector no muestra imagen">
      </div>
      <div>
        <label class="etiqueta" for="g-problema">Problema o síntoma *</label>
        <textarea id="g-problema" class="campo" rows="2" maxlength="500" required [(ngModel)]="b.problema" name="problema"
                  placeholder="Qué ve la persona cuando pasa"></textarea>
      </div>
      <div class="grid gap-3 sm:grid-cols-2">
        <div>
          <label class="etiqueta" for="g-categoria">Categoría (tipo de atención) *</label>
          <select id="g-categoria" class="campo min-h-11" [(ngModel)]="b.categoria" name="categoria">
            @for (c of categorias; track c.valor) { <option [ngValue]="c.valor">{{ c.texto }}</option> }
          </select>
        </div>
        <div>
          <label class="etiqueta" for="g-tags">Etiquetas (separadas por coma)</label>
          <input id="g-tags" class="campo" maxlength="300" [(ngModel)]="b.tags" name="tags" placeholder="proyector, hdmi">
        </div>
      </div>
      <fieldset>
        <legend class="etiqueta">Pasos * (en orden)</legend>
        <ol class="space-y-2">
          @for (p of b.pasos; track $index; let i = $index, ultimo = $last) {
            <li class="flex items-start gap-2">
              <span class="mt-2 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-marca-600 text-sm font-semibold text-white">{{ i + 1 }}</span>
              <label class="sr-only" [for]="'g-paso-' + i">Paso {{ i + 1 }}</label>
              <textarea class="campo flex-1" rows="2" maxlength="500" [id]="'g-paso-' + i" [name]="'paso-' + i"
                        [ngModel]="p" (ngModelChange)="cambiarPaso(i, $event)"></textarea>
              <div class="flex flex-col">
                <button type="button" class="btn-fantasma btn-sm pointer-coarse:min-h-11 pointer-coarse:min-w-11" [disabled]="i === 0"
                        (click)="mover(i, -1)" [attr.aria-label]="'Subir paso ' + (i + 1)" title="Subir"><app-icono nombre="arriba" [tamano]="16" /></button>
                <button type="button" class="btn-fantasma btn-sm pointer-coarse:min-h-11 pointer-coarse:min-w-11" [disabled]="ultimo"
                        (click)="mover(i, 1)" [attr.aria-label]="'Bajar paso ' + (i + 1)" title="Bajar"><app-icono nombre="abajo" [tamano]="16" /></button>
              </div>
              <button type="button" class="btn-fantasma btn-sm mt-1 text-red-700 pointer-coarse:min-h-11 pointer-coarse:min-w-11" [disabled]="b.pasos.length === 1"
                      (click)="quitar(i)" [attr.aria-label]="'Quitar paso ' + (i + 1)" title="Quitar"><app-icono nombre="eliminar" [tamano]="16" /></button>
            </li>
          }
        </ol>
        <button type="button" class="btn-secundario mt-2 min-h-11" [disabled]="b.pasos.length >= 30" (click)="agregar()">
          <app-icono nombre="agregar" [tamano]="16" /> Agregar paso
        </button>
      </fieldset>
      <fieldset>
        <legend class="etiqueta">Fallas de PC que resuelve (opcional)</legend>
        <p class="mb-1.5 text-xs text-texto-3">Cuando alguien marque una de estas fallas, la guía se le sugiere primero.</p>
        @for (c of gruposFallas(); track c.valor) {
          <p class="mt-2 text-xs font-semibold text-texto-2">{{ c.texto }}</p>
          <div class="mt-1 flex flex-wrap gap-1.5">
            @for (f of c.fallas; track f.id) {
              <button type="button" class="chip min-h-9 border" [attr.aria-pressed]="b.fallas_ids.includes(f.id)"
                      [class]="b.fallas_ids.includes(f.id) ? 'border-acento bg-acento text-white' : 'border-borde-fuerte text-texto-2 hover:bg-superficie-2'"
                      (click)="alternarFalla(f.id)">{{ f.nombre }}</button>
            }
          </div>
        } @empty {
          <p class="text-xs text-texto-3">Cargando la lista de fallas…</p>
        }
      </fieldset>
      <fieldset>
        <legend class="etiqueta">Categorías de Soporte (opcional)</legend>
        <p class="mb-1.5 text-xs text-texto-3">Se sugiere en Pendientes y en Nueva atención de Soporte con esa categoría.</p>
        <div class="flex flex-wrap gap-1.5">
          @for (c of categoriasSoporte; track c) {
            <button type="button" class="chip min-h-9 border" [attr.aria-pressed]="b.categorias_soporte.includes(c)"
                    [class]="b.categorias_soporte.includes(c) ? 'border-acento bg-acento text-white' : 'border-borde-fuerte text-texto-2 hover:bg-superficie-2'"
                    (click)="alternarCategoria(c)">{{ c }}</button>
          }
        </div>
      </fieldset>
      <label class="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" class="h-5 w-5 accent-marca-600" [(ngModel)]="b.activo" name="activo"> Activa (se muestra y se sugiere)
      </label>
    </form>
  `,
})
export class GuiaFormComponent {
  readonly borrador = model.required<BorradorGuia>();
  readonly guardando = input(false);
  /** Active PC fallas (catalog), to link the guide */
  readonly fallas = input<FallaPc[]>([]);
  readonly guardar = output<void>();

  protected readonly categorias = CATEGORIAS_GUIA;
  protected readonly categoriasSoporte = CATEGORIAS_SOPORTE;
  protected readonly gruposFallas = computed(() =>
    CATEGORIAS_FALLA.map((c) => ({ ...c, fallas: this.fallas().filter((f) => f.activo && f.categoria === c.valor) }))
      .filter((c) => c.fallas.length));

  protected alternarFalla(id: number): void {
    this.borrador.set({ ...this.borrador(), fallas_ids: alternarId(this.borrador().fallas_ids, id) });
  }

  protected alternarCategoria(categoria: string): void {
    this.borrador.set({ ...this.borrador(), categorias_soporte: alternarId(this.borrador().categorias_soporte, categoria) });
  }

  private conPasos(pasos: string[]): void {
    this.borrador.set({ ...this.borrador(), pasos });
  }

  protected cambiarPaso(i: number, texto: string): void {
    const pasos = [...this.borrador().pasos];
    pasos[i] = texto;
    this.borrador().pasos = pasos;
  }

  protected agregar(): void {
    this.conPasos([...this.borrador().pasos, '']);
  }

  protected quitar(i: number): void {
    this.conPasos(this.borrador().pasos.filter((_, j) => j !== i));
  }

  protected mover(i: number, delta: number): void {
    const pasos = [...this.borrador().pasos];
    [pasos[i], pasos[i + delta]] = [pasos[i + delta], pasos[i]];
    this.conPasos(pasos);
  }
}
