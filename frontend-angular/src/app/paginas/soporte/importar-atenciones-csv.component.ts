import { Component, inject, output, signal } from '@angular/core';
import { IconoComponent } from '../../compartido/icono.component';
import { ErrorSistema } from '../../core/errores';
import { descargarBlob } from '../../core/exportar';
import { NotificacionesService } from '../../core/notificaciones.service';
import { SoporteService } from '../../core/soporte.service';
import { COLUMNAS_CSV_ATENCIONES, ErrorFilaCsv, erroresPorFila, plantillaCsvAtenciones } from './importar-atenciones-csv';

/** Outcome shown after an upload: rows stored (0 when the API rejected the file) and row messages */
interface Resultado {
  insertadas: number;
  rechazo: string;
  errores: ErrorFilaCsv[];
}

/**
 * Legacy CSV import of Soporte attentions (inside the Atenciones modal). The API has no dry
 * run: one upload stores every valid row and reports the rejected or adjusted ones by line.
 */
@Component({
  selector: 'app-importar-atenciones-csv',
  imports: [IconoComponent],
  template: `
    <div class="space-y-4">
      <div class="space-y-1 text-sm text-texto-2">
        <p>CSV separado por <b>;</b> (máx. 2 MB), en UTF-8 (con o sin BOM) o el «CSV» de Excel.
          La primera fila es la cabecera y se ignora; las columnas se leen por posición:</p>
        <ol class="list-decimal space-y-0.5 pl-5">
          @for (c of columnas; track c.nombre) {
            <li><span class="font-mono">{{ c.nombre }}</span>: {{ c.ayuda }}</li>
          }
        </ol>
        <p>Si un texto lleva <b>;</b>, va entre comillas dobles (Excel lo hace solo). Las filas que no se pueden leer se informan por línea. Importar dos veces el mismo archivo duplica las atenciones.</p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <button type="button" class="btn-secundario min-h-11" (click)="descargarPlantilla()">
          <app-icono nombre="descargar" [tamano]="16" /> Descargar plantilla
        </button>
        <label class="btn-secundario min-h-11 cursor-pointer">
          <app-icono nombre="subir" [tamano]="16" /> {{ archivo() ? 'Cambiar archivo' : 'Elegir archivo CSV' }}
          <input type="file" accept=".csv,text/csv" class="sr-only" (change)="elegir($event)">
        </label>
        @if (archivo(); as f) { <span class="min-w-0 truncate text-sm text-texto-2">{{ f.name }}</span> }
      </div>
      <div class="flex justify-end">
        <button type="button" class="btn-primario min-h-11" data-accion="importar" [disabled]="!archivo() || ocupado()" (click)="importar()">
          {{ ocupado() ? 'Importando…' : 'Importar' }}
        </button>
      </div>

      @if (resultado(); as r) {
        <div class="space-y-2 text-sm" role="status">
          @if (r.rechazo) {
            <p class="font-medium text-critico-texto">{{ r.rechazo }}</p>
          } @else {
            <p class="font-medium text-texto">{{ r.insertadas }} {{ r.insertadas === 1 ? 'atención importada' : 'atenciones importadas' }}</p>
          }
          @if (r.errores.length) {
            <p class="text-texto-2">Filas omitidas o ajustadas ({{ r.errores.length }}):</p>
            <div class="superficie-lista max-h-[40vh] overflow-y-auto">
              <table class="tabla tabla-lista tabla-apilada">
                <thead><tr><th scope="col">Fila</th><th scope="col">Detalle</th></tr></thead>
                <tbody>
                  @for (e of r.errores; track $index) {
                    <tr>
                      <td data-etiqueta="Fila" class="tabular-nums">{{ e.fila ?? '—' }}</td>
                      <td data-etiqueta="Detalle" class="text-critico-texto">{{ e.mensaje }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </div>
      }
    </div>
  `,
})
export class ImportarAtencionesCsvComponent {
  private readonly soporte = inject(SoporteService);
  private readonly notificaciones = inject(NotificacionesService);

  /** Emitted after an upload that stored at least one row, with that count */
  readonly importado = output<number>();

  protected readonly columnas = COLUMNAS_CSV_ATENCIONES;
  protected readonly archivo = signal<File | null>(null);
  protected readonly ocupado = signal(false);
  protected readonly resultado = signal<Resultado | null>(null);

  protected descargarPlantilla(): void {
    descargarBlob('plantilla-atenciones-soporte.csv', new Blob([plantillaCsvAtenciones()], { type: 'text/csv;charset=utf-8' }));
  }

  protected elegir(evento: Event): void {
    const campo = evento.target as HTMLInputElement;
    this.archivo.set(campo.files?.[0] ?? null);
    campo.value = '';
    this.resultado.set(null);
  }

  protected async importar(): Promise<void> {
    const archivo = this.archivo();
    if (!archivo || this.ocupado()) return;
    this.ocupado.set(true);
    try {
      const r = await this.soporte.importarCsv(archivo);
      this.resultado.set({ insertadas: r.registros_insertados, rechazo: '', errores: erroresPorFila(r.errores) });
      // The same file again would duplicate every row: it must be picked again on purpose
      this.archivo.set(null);
      this.notificaciones.exito(`${r.registros_insertados} ${r.registros_insertados === 1 ? 'atención importada' : 'atenciones importadas'}`);
      this.importado.emit(r.registros_insertados);
    } catch (e) {
      if (e instanceof ErrorSistema && e.detalles.length) {
        this.resultado.set({ insertadas: 0, rechazo: e.message, errores: erroresPorFila(e.detalles) });
      } else {
        this.notificaciones.error(e, 'No se pudo importar el CSV');
      }
    } finally {
      this.ocupado.set(false);
    }
  }
}
