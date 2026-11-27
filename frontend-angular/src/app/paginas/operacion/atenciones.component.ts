import { Component, computed, inject, input, viewChild } from '@angular/core';
import { IconoComponent } from '../../compartido/icono.component';
import { PageHeaderComponent } from '../../compartido/page-header.component';
import { AuthService } from '../../core/auth.service';
import { PermisosService } from '../../core/permisos.service';
import { TipoAtencion } from '../../core/modelos';
import { AtencionesListaComponent } from './atenciones-lista.component';

/** Página de Atenciones (tickets): encabezado + la lista con alta, estados y export. */
@Component({
  selector: 'app-atenciones',
  imports: [PageHeaderComponent, IconoComponent, AtencionesListaComponent],
  template: `
    <app-page-header titulo="Atenciones de labs"
                     descripcion="Atención a docentes, trabajos técnicos (programas y mantenimiento preventivo o correctivo) y atención personal."
                     [accion]="auth.puedeOperar() && permisos.puedeEditar('atenciones_labs') ? 'Nuevo ticket' : ''" (accionar)="lista()?.nuevo()">
      <button acciones type="button" class="btn-secundario min-h-11" [disabled]="!lista()?.hayTickets()" (click)="lista()?.exportar()">
        <app-icono nombre="descargar" [tamano]="16" /> Exportar
      </button>
    </app-page-header>
    <app-atenciones-lista [labInicial]="labId()" [pcInicial]="pcId()" [nuevoInicial]="nuevo() === '1'" [tipoInicial]="tipoId()" />
  `,
})
export class AtencionesComponent {
  protected readonly auth = inject(AuthService);
  protected readonly permisos = inject(PermisosService);
  /** `?lab=<ambiente id>` (e.g. from the lab board), bound by the router */
  readonly lab = input<string>();
  protected readonly labId = computed(() => Number(this.lab()) || null);
  /** `?pc=<pc id>&nuevo=1`: "Reportar falla" from the ficha de PC opens a prefilled correctivo */
  readonly pc = input<string>();
  readonly nuevo = input<string>();
  /** `?tipo=apertura_lab|cierre_lab&nuevo=1`: "Abrir lab" / "Cerrar lab" from Mi turno */
  readonly tipo = input<string>();
  protected readonly tipoId = computed(() => (this.tipo() === 'apertura_lab' || this.tipo() === 'cierre_lab' ? this.tipo() as TipoAtencion : null));
  protected readonly pcId = computed(() => Number(this.pc()) || null);
  /** The list owns the ticket form and the CSV export; the header only triggers them */
  protected readonly lista = viewChild(AtencionesListaComponent);
}
