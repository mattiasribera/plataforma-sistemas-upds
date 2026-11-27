import { inject, Injectable } from '@angular/core';
import { ApiService } from './api.service';
import { parametrosReporte, ReporteSemanal, SeleccionReporte } from './reporte-semanal';

/**
 * Weekly lab report (`GET /asignacion/reportes/semanal[.pdf]`) for an ISO week or a custom
 * `desde`/`hasta` range; the PDF is fetched with the session token.
 */
@Injectable({ providedIn: 'root' })
export class ReporteSemanalService {
  private readonly api = inject(ApiService);

  datos(seleccion: SeleccionReporte): Promise<ReporteSemanal> {
    return this.api.get<ReporteSemanal>('/reportes/semanal', parametrosReporte(seleccion));
  }

  pdf(seleccion: SeleccionReporte): Promise<Blob> {
    return this.api.getBlob('/reportes/semanal.pdf', parametrosReporte(seleccion));
  }
}
