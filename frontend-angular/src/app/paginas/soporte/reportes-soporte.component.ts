import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { CampoFechaComponent } from '../../compartido/campo-fecha.component';
import { FormsModule } from '@angular/forms';
import { PageHeaderComponent } from '../../compartido/page-header.component';
import { ActivatedRoute, Router } from '@angular/router';
import { hoyIso } from '../../core/fechas';
import { NotificacionesService } from '../../core/notificaciones.service';
import { PanelSoporteService, ReporteSoporte, VistaReporte } from '../../core/panel-soporte.service';
import { ReportesSoporteVistaComponent } from './reportes-soporte-vista.component';

/**
 * Monthly Soporte report (container), ported from Django `reportes_vista`.
 * The period lives in the URL (`?mes=YYYY-MM&vista=mes|anio`, current month
 * by default) so a report can be shared; the API computes the payload.
 * "Imprimir / Guardar PDF" prints only the report (print CSS in styles.css).
 */
@Component({
  selector: 'app-reportes-soporte',
  imports: [CampoFechaComponent, PageHeaderComponent, FormsModule, ReportesSoporteVistaComponent],
  styles: `
    :host { --serie-1: #2a78d6; --serie-2: #eb6834; --serie-3: #1baf7a; --serie-4: #eda100; --serie-5: #e87ba4; --serie-6: #008300; }
    :host-context(.oscuro) { --serie-1: #3987e5; --serie-2: #d95926; --serie-3: #199e70; --serie-4: #c98500; --serie-5: #d55181; --serie-6: #008300; }
  `,
  template: `
    <div class="zona-reporte">
      <app-page-header titulo="Reporte mensual — Soporte Técnico" [descripcion]="descripcion()"
                       accion="Imprimir / Guardar PDF" accionIcono="imprimir" [accionDeshabilitada]="!reporte()" (accionar)="imprimir()">
        <div acciones class="flex flex-wrap items-end gap-2">
          <div>
            <label class="etiqueta" for="rep-mes">Mes</label>
            <app-campo-fecha inputId="rep-mes" modo="mes" class="w-44" [permitirBorrar]="false" [valor]="mes" (valorChange)="mes = $event ?? mes" />
          </div>
          <div class="flex rounded-control border border-borde-fuerte p-0.5 text-sm" role="radiogroup" aria-label="Vista">
            <button type="button" role="radio" class="toque rounded-lg px-3 py-1" [attr.aria-checked]="vista() === 'mes'"
                    [class]="vista() === 'mes' ? 'bg-acento text-white' : 'text-texto-2'" (click)="vista.set('mes')">Mes</button>
            <button type="button" role="radio" class="toque rounded-lg px-3 py-1" [attr.aria-checked]="vista() === 'anio'"
                    [class]="vista() === 'anio' ? 'bg-acento text-white' : 'text-texto-2'" (click)="vista.set('anio')">Acumulado del año</button>
          </div>
          <button class="btn-secundario min-h-11" (click)="ver()">Ver</button>
        </div>
      </app-page-header>

      @if (reporte(); as r) {
        <app-reportes-soporte-vista [reporte]="r" />
      } @else if (cargando()) {
        <p class="tarjeta py-10 text-center text-sm text-texto-3">Cargando…</p>
      } @else {
        <div class="tarjeta py-10 text-center text-sm text-texto-3">
          <p>No se pudo cargar el reporte. Reintenta.</p>
          <button class="btn-secundario btn-sm mt-3" (click)="cargar()">Reintentar</button>
        </div>
      }
    </div>
  `,
})
export class ReportesSoporteComponent implements OnInit {
  private readonly panel = inject(PanelSoporteService);
  private readonly notificaciones = inject(NotificacionesService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected mes = hoyIso().slice(0, 7);
  protected readonly vista = signal<VistaReporte>('mes');
  protected readonly reporte = signal<ReporteSoporte | null>(null);
  protected readonly descripcion = computed(() => {
    const r = this.reporte();
    return r ? `${r.periodo.etiqueta} · Equipo de Soporte Técnico · generado ${r.metodologia.generado_en}` : '';
  });
  protected readonly cargando = signal(false);

  ngOnInit(): void {
    // The URL owns the period: every change of ?mes/?vista reloads the report
    this.route.queryParamMap.subscribe((q) => {
      const mes = q.get('mes') ?? '';
      if (/^\d{4}-\d{2}$/.test(mes)) this.mes = mes;
      this.vista.set(q.get('vista') === 'anio' ? 'anio' : 'mes');
      void this.cargar();
    });
  }

  protected ver(): void {
    if (!/^\d{4}-\d{2}$/.test(this.mes ?? '')) return;
    void this.router.navigate([], { relativeTo: this.route, queryParams: { mes: this.mes, vista: this.vista() } });
  }

  protected async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      const r = await this.panel.reporte(this.mes, this.vista());
      this.reporte.set(r);
      this.mes = r.periodo.mes;
    } catch (e) {
      this.reporte.set(null);
      this.notificaciones.error(e, 'No se cargó el reporte');
    } finally {
      this.cargando.set(false);
    }
  }

  protected imprimir(): void {
    document.body.classList.add('imprimiendo-reporte');
    window.addEventListener('afterprint', () => document.body.classList.remove('imprimiendo-reporte'), { once: true });
    window.print();
  }
}
