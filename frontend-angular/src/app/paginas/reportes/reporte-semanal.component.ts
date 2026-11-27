import { Component, computed, inject, signal } from '@angular/core';
import { CampoFechaComponent } from '../../compartido/campo-fecha.component';
import { IconoComponent } from '../../compartido/icono.component';
import { ModalComponent } from '../../compartido/modal.component';
import { descargarBlob } from '../../core/exportar';
import { fechaCorta, hoyIso } from '../../core/fechas';
import { NotificacionesService } from '../../core/notificaciones.service';
import {
  errorRango, MAX_DIAS_RANGO, moverSemana, nombrePdfReporte, rangoSemana, ReporteSemanal, SeleccionReporte, semanaIso,
} from '../../core/reporte-semanal';
import { ReporteSemanalService } from '../../core/reporte-semanal.service';
import { ReporteSemanalVistaComponent } from './reporte-semanal-vista.component';

type ModoReporte = SeleccionReporte['modo'];

/**
 * Weekly lab report (B2): pick an ISO week or a custom range (up to 31 days), then see it on
 * screen or open / download its PDF (occupation, PC operativity, cesiones, reubicaciones,
 * tickets). Both come from the same API with the same selection; the PDF is fetched as a blob
 * with the session token. Shown in Registros and in the Centro de control to whoever passes
 * the API guard (`PermisosService.reporteSemanal`).
 */
@Component({
  selector: 'app-reporte-semanal',
  imports: [IconoComponent, CampoFechaComponent, ModalComponent, ReporteSemanalVistaComponent],
  template: `
    <div class="mb-3 inline-flex rounded-lg bg-superficie-3 p-0.5" role="group" aria-label="Periodo del reporte">
      @for (m of modos; track m.valor) {
        <button type="button" class="toque rounded-md px-3 py-1 text-sm font-medium transition" [attr.aria-pressed]="modo() === m.valor"
                [class]="modo() === m.valor ? 'bg-superficie text-acento-texto shadow-sombra-1' : 'text-texto-2'"
                (click)="modo.set(m.valor)">{{ m.texto }}</button>
      }
    </div>

    @if (modo() === 'semana') {
      <div class="flex flex-wrap items-center gap-2">
        <button type="button" class="btn-icono" (click)="mover(-1)" aria-label="Semana anterior"><app-icono nombre="anterior" [tamano]="16" /></button>
        <span class="min-w-0 text-sm font-semibold tabular-nums" aria-live="polite">
          Semana {{ numero() }} · {{ fechaCorta(rango().desde) }} – {{ fechaCorta(rango().hasta) }}
        </span>
        <button type="button" class="btn-icono" (click)="mover(1)" [disabled]="esActual()" aria-label="Semana siguiente">
          <app-icono nombre="siguiente" [tamano]="16" />
        </button>
        @if (!esActual()) { <button type="button" class="btn-secundario btn-sm" (click)="semana.set(actual)">Esta semana</button> }
      </div>
    } @else {
      <div class="grid max-w-md grid-cols-2 gap-2">
        <div>
          <label class="etiqueta" for="reporte-desde">Desde</label>
          <app-campo-fecha inputId="reporte-desde" [valor]="desde()" (valorChange)="desde.set($event ?? '')" [max]="hasta() || hoy" />
        </div>
        <div>
          <label class="etiqueta" for="reporte-hasta">Hasta</label>
          <app-campo-fecha inputId="reporte-hasta" [valor]="hasta()" (valorChange)="hasta.set($event ?? '')" [min]="desde() || null" [max]="hoy" />
        </div>
      </div>
      @if (errorDelRango(); as e) {
        <p class="mt-1 text-[13px] text-texto-3" role="status">{{ e }}</p>
      } @else {
        <p class="mt-1 text-[13px] text-texto-3">Hasta {{ maxDias }} días.</p>
      }
    }

    <div class="mt-3 flex flex-wrap gap-2">
      <button type="button" class="btn-primario" (click)="verEnPantalla()" [disabled]="cargando() || !seleccion()">
        <app-icono nombre="ver" [tamano]="16" /> Ver en pantalla
      </button>
      <button type="button" class="btn-secundario" (click)="ver()" [disabled]="cargando() || !seleccion()">
        <app-icono nombre="imprimir" [tamano]="16" /> Ver PDF
      </button>
      <button type="button" class="btn-secundario" (click)="descargar()" [disabled]="cargando() || !seleccion()">
        <app-icono nombre="descargar" [tamano]="16" /> Descargar PDF
      </button>
    </div>
    @if (cargando()) { <p class="mt-2 text-[13px] text-texto-3" role="status">Preparando el reporte…</p> }

    <app-modal [abierto]="!!datos()" [titulo]="tituloDatos()" ancho="xl" (cerrar)="datos.set(null)">
      @if (datos(); as d) { <app-reporte-semanal-vista [reporte]="d" /> }
    </app-modal>
  `,
})
export class ReporteSemanalComponent {
  private readonly servicio = inject(ReporteSemanalService);
  private readonly notificaciones = inject(NotificacionesService);

  protected readonly modos: readonly { valor: ModoReporte; texto: string }[] = [
    { valor: 'semana', texto: 'Semana' },
    { valor: 'rango', texto: 'Rango de fechas' },
  ];
  protected readonly maxDias = MAX_DIAS_RANGO;
  protected readonly hoy = hoyIso();
  protected readonly actual = semanaIso(this.hoy);
  protected readonly modo = signal<ModoReporte>('semana');
  protected readonly semana = signal(this.actual);
  /** Custom range, starting on this week so it is valid right away */
  protected readonly desde = signal(rangoSemana(this.actual).desde);
  protected readonly hasta = signal(this.hoy);
  protected readonly cargando = signal(false);
  /** JSON report shown on screen (null: closed) */
  protected readonly datos = signal<ReporteSemanal | null>(null);
  protected readonly rango = computed(() => rangoSemana(this.semana()));
  protected readonly numero = computed(() => Number(this.semana().split('-W')[1]));
  protected readonly esActual = computed(() => this.semana() === this.actual);
  protected readonly errorDelRango = computed(() => errorRango(this.desde(), this.hasta()));
  /** What the three buttons ask for; null while the custom range is invalid */
  protected readonly seleccion = computed<SeleccionReporte | null>(() => {
    if (this.modo() === 'semana') return { modo: 'semana', semana: this.semana() };
    return this.errorDelRango() ? null : { modo: 'rango', desde: this.desde(), hasta: this.hasta() };
  });
  protected readonly tituloDatos = computed(() => {
    const d = this.datos();
    if (!d) return '';
    return this.modo() === 'semana' ? `Reporte semanal · Semana ${Number(d.semana.split('-W')[1])}` : 'Reporte de laboratorios';
  });
  protected readonly fechaCorta = fechaCorta;

  protected mover(semanas: number): void {
    this.semana.update((s) => moverSemana(s, semanas));
  }

  protected async verEnPantalla(): Promise<void> {
    const seleccion = this.seleccion();
    if (!seleccion) return;
    this.cargando.set(true);
    try {
      this.datos.set(await this.servicio.datos(seleccion));
    } catch (e) {
      this.notificaciones.error(e, 'No se pudo generar el reporte');
    } finally {
      this.cargando.set(false);
    }
  }

  /** Opens the PDF in a new tab (opened before the request so the browser does not block it) */
  protected async ver(): Promise<void> {
    const seleccion = this.seleccion();
    if (!seleccion) return;
    const pestana = window.open('', '_blank');
    const blob = await this.pedir(seleccion);
    if (!blob) {
      pestana?.close();
      return;
    }
    const url = URL.createObjectURL(blob);
    if (pestana) pestana.location.href = url;
    else descargarBlob(nombrePdfReporte(seleccion), blob);
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  protected async descargar(): Promise<void> {
    const seleccion = this.seleccion();
    if (!seleccion) return;
    const blob = await this.pedir(seleccion);
    if (blob) descargarBlob(nombrePdfReporte(seleccion), blob);
  }

  private async pedir(seleccion: SeleccionReporte): Promise<Blob | null> {
    this.cargando.set(true);
    try {
      return await this.servicio.pdf(seleccion);
    } catch (e) {
      this.notificaciones.error(e, 'No se pudo generar el reporte');
      return null;
    } finally {
      this.cargando.set(false);
    }
  }
}
