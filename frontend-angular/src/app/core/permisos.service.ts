import { computed, inject, Injectable } from '@angular/core';
import { AuthService } from './auth.service';
import { alcanza, MapaPermisos, ModuloPermiso, nivelEn, NivelPermiso, puedeReporteSemanal } from './permisos';

/**
 * Session permissions per screen module, read from `/asignacion/me` (see `core/permisos.ts`).
 * `ver` shows the screen read-only; `editar` adds create/edit/delete actions.
 * The API enforces the same levels; this only shapes the UI.
 */
@Injectable({ providedIn: 'root' })
export class PermisosService {
  private readonly auth = inject(AuthService);

  /** Effective level per module of the session (empty without a session; the role's defaults under a UI-only "Ver como") */
  readonly mapa = computed<MapaPermisos>(() => this.auth.permisosPantalla());

  /** Weekly lab report: `horario_academico` editar or the Jefe role, a developer included (same guard as the API) */
  readonly reporteSemanal = computed(() => puedeReporteSemanal(this.mapa(), this.auth.actuaComoJefe()));

  nivel(modulo: ModuloPermiso): NivelPermiso {
    return nivelEn(this.mapa(), modulo);
  }

  puedeVer(modulo: ModuloPermiso): boolean {
    return alcanza(this.mapa(), modulo, 'ver');
  }

  puedeEditar(modulo: ModuloPermiso): boolean {
    return alcanza(this.mapa(), modulo, 'editar');
  }
}
