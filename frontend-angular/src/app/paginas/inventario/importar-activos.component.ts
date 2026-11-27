import { Component, computed, inject, output, signal } from '@angular/core';
import { EstadoChipComponent, EstiloEstado } from '../../compartido/estado-chip.component';
import { IconoComponent } from '../../compartido/icono.component';
import { descargarBlob } from '../../core/exportar';
import { InventarioService, ReporteImportacion } from '../../core/inventario.service';
import { NotificacionesService } from '../../core/notificaciones.service';
import { filasVistaPrevia } from './inventario';

const ESTADOS_FILA: Record<string, EstiloEstado> = {
  ok: { etiqueta: 'Lista', tono: 'exito' },
  error: { etiqueta: 'Con errores', tono: 'error' },
};

/**
 * CSV import of assets (container inside the Inventario modal): pick a file, validate it
 * (dry run: every row with its errors), then import it all at once. Import is only offered when
 * no row has errors; the API applies it all-or-nothing anyway.
 */
@Component({
  selector: 'app-importar-activos',
  imports: [EstadoChipComponent, IconoComponent],
  template: `
    <div class="space-y-4">
      <div class="text-sm text-texto-2">
        <p>Sube un CSV en UTF-8 separado por <b>;</b> o <b>,</b> con las columnas de la plantilla. Obligatorias:
          <span class="font-mono">codigo_activo</span>, <span class="font-mono">tipo</span> y <span class="font-mono">area</span>
          (código o nombre exacto del área). Fechas en AAAA-MM-DD o DD/MM/AAAA.</p>
        <p class="mt-1">Los códigos que ya existen no se actualizan: se marcan como error.</p>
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

      @if (reporte(); as r) {
        <div class="flex flex-wrap items-center gap-2 text-sm" role="status">
          <span class="text-texto">{{ r.total }} {{ r.total === 1 ? 'fila' : 'filas' }}:</span>
          <app-estado-chip estado="ok" [mapa]="estadosFila" [etiqueta]="r.validas + ' listas'" />
          @if (r.con_errores) {
            <app-estado-chip estado="error" [mapa]="estadosFila" [etiqueta]="r.con_errores + ' con errores'" />
            <label class="toque ml-auto flex items-center gap-2">
              <input type="checkbox" class="h-5 w-5 accent-marca-600" [checked]="soloErrores()" (change)="soloErrores.set(!soloErrores())"> Solo errores
            </label>
          }
        </div>
        <div class="superficie-lista max-h-[50vh] overflow-y-auto">
          <table class="tabla tabla-lista tabla-apilada">
            <thead><tr><th scope="col">Fila</th><th scope="col">Código</th><th scope="col">Resultado</th></tr></thead>
            <tbody>
              @for (f of filas(); track f.fila) {
                <tr>
                  <td data-etiqueta="Fila" class="tabular-nums">{{ f.fila }}</td>
                  <td data-etiqueta="Código" class="font-mono">{{ f.codigo_activo || '—' }}</td>
                  <td data-etiqueta="Resultado">
                    @if (f.errores.length) {
                      <ul class="list-disc space-y-0.5 pl-4 text-critico-texto">
                        @for (e of f.errores; track $index) { <li>{{ e }}</li> }
                      </ul>
                    } @else {
                      <app-estado-chip estado="ok" [mapa]="estadosFila" />
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </div>
  `,
})
export class ImportarActivosComponent {
  private readonly servicio = inject(InventarioService);
  private readonly notificaciones = inject(NotificacionesService);

  /** Emitted after a successful import with the number of assets created */
  readonly importado = output<number>();

  protected readonly estadosFila = ESTADOS_FILA;
  protected readonly archivo = signal<File | null>(null);
  readonly reporte = signal<ReporteImportacion | null>(null);
  readonly ocupado = signal(false);
  protected readonly soloErrores = signal(false);
  protected readonly filas = computed(() => {
    const r = this.reporte();
    return r ? filasVistaPrevia(r, this.soloErrores()) : [];
  });
  /** The container's "Importar" button: a validated file without errors */
  readonly listo = computed(() => {
    const r = this.reporte();
    return !!r && r.total > 0 && r.con_errores === 0 && !this.ocupado();
  });

  protected async descargarPlantilla(): Promise<void> {
    try {
      descargarBlob('plantilla-activos.csv', await this.servicio.plantilla());
    } catch (e) {
      this.notificaciones.error(e, 'No se descargó la plantilla');
    }
  }

  protected elegir(evento: Event): void {
    const campo = evento.target as HTMLInputElement;
    const archivo = campo.files?.[0] ?? null;
    campo.value = '';
    this.archivo.set(archivo);
    this.reporte.set(null);
    this.soloErrores.set(false);
    if (archivo) void this.validar();
  }

  /** Dry run: the report of every row, nothing written */
  async validar(): Promise<void> {
    const archivo = this.archivo();
    if (!archivo) return;
    this.ocupado.set(true);
    try {
      const reporte = await this.servicio.importar(archivo, true);
      this.reporte.set(reporte);
      this.soloErrores.set(reporte.con_errores > 0);
    } catch (e) {
      this.notificaciones.error(e, 'No se pudo leer el archivo');
    } finally {
      this.ocupado.set(false);
    }
  }

  async importar(): Promise<void> {
    const archivo = this.archivo();
    if (!archivo || !this.listo()) return;
    this.ocupado.set(true);
    try {
      const reporte = await this.servicio.importar(archivo, false);
      this.notificaciones.exito(`${reporte.importados} ${reporte.importados === 1 ? 'activo importado' : 'activos importados'}.`);
      this.importado.emit(reporte.importados);
    } catch (e) {
      this.notificaciones.error(e, 'No se importó: revisa el archivo');
      await this.validar();
    } finally {
      this.ocupado.set(false);
    }
  }
}
