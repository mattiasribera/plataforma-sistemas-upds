import { Component, computed, inject, input, OnDestroy, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CodigoQrComponent } from '../../compartido/codigo-qr.component';
import { EstadoVacioComponent } from '../../compartido/estado-vacio.component';
import { Miga, PageHeaderComponent } from '../../compartido/page-header.component';
import { CatalogosService } from '../../core/catalogos.service';
import { urlFichaPc } from '../../core/ficha-pc';

/**
 * Printable sheet of QR stickers for one lab (`/laboratorios/:ambiente/etiquetas-qr`):
 * each sticker has the QR of the PC's ficha (absolute URL on the current domain),
 * its etiqueta, the lab and the asset code. Prints on A4 with only the grid.
 */
@Component({
  selector: 'app-etiquetas-qr',
  imports: [CodigoQrComponent, EstadoVacioComponent, FormsModule, PageHeaderComponent],
  template: `
    <div class="no-imprimir">
      <app-page-header titulo="Etiquetas QR" [migas]="migas()"
                       [descripcion]="(lab()?.nombre ?? '') + ' · ' + pcs().length + ' etiquetas. Al escanear una, se abre la ficha de esa PC.'"
                       accion="Imprimir" accionIcono="imprimir" [accionDeshabilitada]="!pcs().length" (accionar)="imprimir()" />
      <label class="mb-4 flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" [ngModel]="conBajas()" (ngModelChange)="conBajas.set($event)" name="bajas"> Incluir PCs de baja
      </label>
    </div>

    @if (pcs().length) {
      <div class="hoja-qr zona-reporte">
        @for (pc of pcs(); track pc.id) {
          <article class="etiqueta-qr">
            <app-codigo-qr [texto]="url(pc.id)" tamano="26mm" [etiqueta]="'Ficha de ' + pc.etiqueta" />
            <div class="min-w-0">
              <p class="text-base font-bold leading-tight">{{ pc.etiqueta }}</p>
              <p class="text-xs">{{ lab()?.codigo }}</p>
              @if (pc.codigo_activo) { <p class="font-mono text-[11px]">{{ pc.codigo_activo }}</p> }
              <p class="mt-1 text-[9px] leading-tight text-slate-600">Escanea para ver o reportar</p>
            </div>
          </article>
        }
      </div>
    } @else if (catalogos.cargado()) {
      <app-estado-vacio [titulo]="lab() ? 'Este laboratorio no tiene PCs' : 'No encontramos el laboratorio'"
                        descripcion="Registra las PCs en el inventario del laboratorio y vuelve a esta hoja." />
    } @else {
      <p class="p-8 text-center text-sm text-slate-500">Cargando…</p>
    }
  `,
  styles: `
    .hoja-qr { display: grid; grid-template-columns: repeat(auto-fill, minmax(62mm, 1fr)); gap: 3mm; }
    .etiqueta-qr { display: flex; align-items: center; gap: 3mm; padding: 3mm; min-height: 34mm;
                   border: 1px dashed #94a3b8; border-radius: 2mm; background: #fff; color: #000; break-inside: avoid; }
    @page { size: A4 portrait; margin: 8mm; }
    @media print {
      .hoja-qr { grid-template-columns: repeat(3, 1fr); gap: 2mm; }
    }
  `,
})
export class EtiquetasQrComponent implements OnInit, OnDestroy {
  protected readonly catalogos = inject(CatalogosService);

  /** Route param: lab code */
  readonly ambiente = input<string>('');
  protected readonly conBajas = signal(false);

  protected readonly lab = computed(() => this.catalogos.ambientes().find((a) => a.codigo === this.ambiente()) ?? null);
  protected readonly pcs = computed(() => {
    const lab = this.lab();
    const pcs = lab ? (this.catalogos.pcsPorAmbiente().get(lab.id) ?? []) : [];
    return pcs.filter((pc) => this.conBajas() || pc.estado !== 'baja');
  });
  protected readonly migas = computed<Miga[]>(() => [
    { etiqueta: 'Laboratorios', ruta: '/laboratorios' }, { etiqueta: this.ambiente() },
  ]);

  ngOnInit(): void {
    // Ctrl+P also prints just the sheet (no menu, no header)
    document.body.classList.add('imprimiendo-reporte');
    void this.catalogos.cargarTodo();
  }

  ngOnDestroy(): void {
    document.body.classList.remove('imprimiendo-reporte');
  }

  protected url(pcId: number): string {
    return urlFichaPc(this.ambiente(), pcId);
  }

  protected imprimir(): void {
    window.print();
  }
}
