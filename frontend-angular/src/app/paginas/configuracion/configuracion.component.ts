import { Component, computed, inject, input } from '@angular/core';
import { Router } from '@angular/router';
import { MenuSeccionesComponent, SeccionMenu } from '../../compartido/menu-secciones.component';
import { AuthService } from '../../core/auth.service';
import { PermisosService } from '../../core/permisos.service';
import { CarrerasComponent } from '../catalogos/carreras.component';
import { DocentesComponent } from '../catalogos/docentes.component';
import { FeriadosComponent } from '../catalogos/feriados.component';
import { MateriasComponent } from '../catalogos/materias.component';
import { ChecklistItemsComponent } from '../catalogos/checklist-items.component';

/** Secciones de configuración */
type Pestana = 'docentes' | 'materias' | 'carreras' | 'feriados' | 'checklist';

/**
 * Configuración: primero un menú de tarjetas y, al tocar una, su catálogo
 * (docentes, materias, facultades, feriados y checklist).
 * Usuarios y laboratorios tienen su propia pantalla en el menú.
 */
@Component({
  selector: 'app-configuracion',
  imports: [MenuSeccionesComponent, DocentesComponent, MateriasComponent, CarrerasComponent, FeriadosComponent, ChecklistItemsComponent],
  template: `
    <app-menu-secciones titulo="Configuración" subtitulo="Catálogos y ajustes del sistema." [secciones]="visibles()" [seccionActual]="actual()"
                        (elegir)="cambiar($event)" (volver)="cambiar(null)" />
    @switch (actual()?.clave) {
      @case ('docentes') { <app-docentes /> }
      @case ('materias') { <app-materias /> }
      @case ('carreras') { <app-carreras /> }
      @case ('feriados') { <app-feriados /> }
      @case ('checklist') { <app-checklist-items /> }
    }
  `,
})
export class ConfiguracionComponent {
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly permisos = inject(PermisosService);

  /** Sección abierta, desde la URL (?pestana=docentes) */
  readonly pestana = input<string>();

  /**
   * `visible`: who sees the card. The catalogues need `catalogos` ver (read-only below editar,
   * e.g. Encargado and Decano by default); the lab checklist belongs to whoever manages the team.
   */
  private readonly secciones: (SeccionMenu<Pestana> & { visible: (a: AuthService) => boolean })[] = [
    { clave: 'docentes', texto: 'Docentes', descripcion: 'Datos de contacto, facultades y materias', icono: 'docente', visible: () => this.permisos.puedeVer('catalogos') },
    { clave: 'materias', texto: 'Materias', descripcion: 'Materias que se dictan en los laboratorios', icono: 'materia', visible: () => this.permisos.puedeVer('catalogos') },
    { clave: 'carreras', texto: 'Facultades', descripcion: 'Carreras con su sigla y color', icono: 'carrera', visible: () => this.permisos.puedeVer('catalogos') },
    { clave: 'feriados', texto: 'Feriados', descripcion: 'Días sin clases (se bloquean en el calendario)', icono: 'calendario', visible: () => this.permisos.puedeVer('catalogos') },
    { clave: 'checklist', texto: 'Checklist de laboratorio', descripcion: 'Puntos a revisar al abrir y cerrar un laboratorio', icono: 'cierre', visible: (a) => a.puedeGestionarAuxiliares() },
  ];
  protected readonly visibles = computed(() => this.secciones.filter((s) => s.visible(this.auth)));
  protected readonly actual = computed(() => this.visibles().find((s) => s.clave === this.pestana()) ?? null);

  /** Abre una sección (o vuelve al menú) dejándola en el historial del navegador */
  protected cambiar(clave: string | null): void {
    void this.router.navigate([], { queryParams: { pestana: clave } });
  }
}
