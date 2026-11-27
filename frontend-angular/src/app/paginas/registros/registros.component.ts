import { Component, computed, inject, input } from '@angular/core';
import { Router } from '@angular/router';
import { MenuSeccionesComponent, SeccionMenu } from '../../compartido/menu-secciones.component';
import { AuthService } from '../../core/auth.service';
import { PermisosService } from '../../core/permisos.service';
import { AsignacionesListaComponent } from '../asignaciones/asignaciones-lista.component';
import { CesionesListaComponent } from '../cesiones/cesiones-lista.component';
import { ConflictosComponent } from '../conflictos/conflictos.component';
import { ReservasListaComponent } from '../reservas/reservas-lista.component';
import { ReporteSemanalComponent } from '../reportes/reporte-semanal.component';

/** Secciones disponibles */
type Pestana = 'asignaciones' | 'cesiones' | 'eventos' | 'conflictos' | 'reporte';

/**
 * Registros: primero un menú de tarjetas y, al tocar una, su lista
 * (asignaciones, cesiones, eventos/defensas o conflictos) y, para quien puede verlo, el
 * reporte semanal de laboratorios en PDF.
 * La sección abierta queda en la URL (?pestana=cesiones): "atrás" vuelve al menú.
 */
@Component({
  selector: 'app-registros',
  imports: [MenuSeccionesComponent, AsignacionesListaComponent, CesionesListaComponent, ReservasListaComponent, ConflictosComponent,
    ReporteSemanalComponent],
  template: `
    <app-menu-secciones titulo="Registros" subtitulo="Elige qué quieres ver." [secciones]="secciones()" [seccionActual]="actual()"
                        (elegir)="cambiar($event)" (volver)="cambiar(null)" />
    @switch (actual()?.clave) {
      @case ('asignaciones') { <app-asignaciones-lista /> }
      @case ('cesiones') { <app-cesiones-lista /> }
      @case ('eventos') { <app-reservas-lista /> }
      @case ('conflictos') { <app-conflictos /> }
      @case ('reporte') {
        <section class="tarjeta p-4" aria-labelledby="registros-reporte">
          <h2 id="registros-reporte" class="font-semibold">Reporte semanal de laboratorios</h2>
          <p class="mb-3 mt-1 text-sm text-texto-2">Ocupación, operatividad de PCs, cesiones, reubicaciones y tickets, por semana o rango de fechas, en pantalla o en PDF.</p>
          <app-reporte-semanal />
        </section>
      }
    }
  `,
})
export class RegistrosComponent {
  private readonly router = inject(Router);
  private readonly permisos = inject(PermisosService);
  private readonly auth = inject(AuthService);

  /** Sección abierta, desde la URL (?pestana=cesiones) */
  readonly pestana = input<string>();

  private readonly todas: SeccionMenu<Pestana>[] = [
    { clave: 'asignaciones', texto: 'Asignaciones', descripcion: 'Clases asignadas a los laboratorios', icono: 'asignacion' },
    { clave: 'cesiones', texto: 'Cesiones', descripcion: 'Horarios cedidos a otro docente', icono: 'ceder' },
    { clave: 'eventos', texto: 'Eventos y defensas', descripcion: 'Eventos, defensas y mantenimientos', icono: 'evento' },
    { clave: 'conflictos', texto: 'Conflictos', descripcion: 'Choques de laboratorio o de docente', icono: 'alerta' },
    { clave: 'reporte', texto: 'Reporte semanal', descripcion: 'PDF de la semana de los laboratorios', icono: 'imprimir' },
  ];
  /** Sections about the lab staff's operation, kept out of the Decano's view */
  private static readonly SIN_DECANO: readonly Pestana[] = ['conflictos', 'reporte'];
  /** The weekly report only for whoever passes its API guard; the Decano sees neither staff section */
  protected readonly secciones = computed(() => this.todas.filter((s) =>
    (s.clave !== 'reporte' || this.permisos.reporteSemanal())
    && !(this.auth.esDecano() && RegistrosComponent.SIN_DECANO.includes(s.clave))));
  protected readonly actual = computed(() => this.secciones().find((s) => s.clave === this.pestana()) ?? null);

  /** Abre una sección (o vuelve al menú) dejándola en el historial del navegador */
  protected cambiar(clave: string | null): void {
    void this.router.navigate([], { queryParams: { pestana: clave } });
  }
}
