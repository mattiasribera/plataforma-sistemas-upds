import { Component, computed, inject } from '@angular/core';
import { AuthService } from '../../core/auth.service';
import { RolSoporte } from '../../core/modelos';

/** Short visible name of a role for the banner and the selector */
export function nombreVista(rol: RolSoporte): string {
  return rol === 'Tecnico' ? 'Técnico' : rol;
}

/**
 * Top banner while a developer views the app as another role: QA mode (the API answers as
 * that role, read-only) or the UI-only view (their developer permissions stay on).
 * Always offers the way out.
 */
@Component({
  selector: 'app-banda-ver-como',
  template: `
    @if (auth.qaActivo()) {
      <div data-banda="qa" role="status" class="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-atencion-punto/40 bg-atencion-fondo px-4 py-2 text-[13px] text-atencion-texto">
        <p class="min-w-0 flex-1">
          <strong class="font-titulo font-semibold">Modo QA · viendo como {{ rol() }} · solo lectura</strong>
          <span class="block text-[12px] opacity-90 sm:inline sm:ml-1">Simula el rol, no a una persona: los datos de “lo mío” siguen siendo los tuyos.</span>
        </p>
        <button type="button" class="btn-secundario btn-sm shrink-0" (click)="salir()">Salir</button>
      </div>
    } @else if (auth.vistaUi()) {
      <div data-banda="vista" role="status" class="flex items-center gap-3 border-b border-borde bg-acento-suave px-4 py-1.5 text-[12.5px] text-acento-texto">
        <p class="min-w-0 flex-1">Vista de {{ rol() }} · tus permisos de developer siguen activos</p>
        <button type="button" class="btn-fantasma btn-sm shrink-0" (click)="salir()">Salir</button>
      </div>
    }
  `,
})
export class BandaVerComoComponent {
  protected readonly auth = inject(AuthService);
  protected readonly rol = computed(() => {
    const rol = this.auth.vistaComo();
    return rol ? nombreVista(rol) : '';
  });

  protected salir(): Promise<void> {
    return this.auth.elegirVistaComo(null);
  }
}
