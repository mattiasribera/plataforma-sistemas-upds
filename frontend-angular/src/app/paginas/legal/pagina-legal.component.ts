import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NOMBRE_APP } from '../../core/marca';

/**
 * Shell of the public legal pages (no session): the login's UPDS identity band, the title,
 * the projected text and the links between both pages and back to login.
 */
@Component({
  selector: 'app-pagina-legal',
  imports: [RouterLink],
  template: `
    <div class="min-h-dvh bg-fondo">
      <header class="panel-identidad bg-identidad px-4 pt-6 pb-7 text-white sm:px-8">
        <div class="mx-auto max-w-2xl">
          <div class="flex items-center gap-2.5">
            <span class="inline-flex shrink-0 items-center gap-[3px]" aria-hidden="true"><i class="esfera"></i><i class="esfera esfera-verde"></i><i class="esfera esfera-azul"></i></span>
            <img src="logotipo-upds.png" alt="UPDS" width="65" height="17" class="h-[17px] w-auto shrink-0 brightness-0 invert">
            <span class="h-[18px] w-px shrink-0 bg-white/30" aria-hidden="true"></span>
            <span class="shrink-0 font-titulo text-sm font-semibold whitespace-nowrap text-white/85">{{ nombreApp }}</span>
          </div>
          <p class="mt-5 text-sm text-white/75">Sistemas UPDS — Departamento de Sistemas, Universidad Privada Domingo Savio (Santa Cruz)</p>
          <h1 class="mt-1 font-titulo text-[28px] leading-tight font-bold tracking-tight text-balance sm:text-4xl">{{ titulo() }}</h1>
          <p class="mt-2 text-xs text-white/60">Última actualización: {{ actualizado }}</p>
        </div>
      </header>

      <main class="px-4 pt-8 pb-12 sm:px-8">
        <div class="mx-auto max-w-2xl">
          <div class="texto-legal space-y-6 text-[15px] leading-relaxed text-texto">
            <ng-content />
          </div>

          <nav class="mt-10 flex flex-wrap gap-x-5 gap-y-2 border-t border-borde pt-5 text-sm" aria-label="Páginas legales">
            <a routerLink="/login" class="enlace-legal">Volver al inicio de sesión</a>
            @if (otra() === 'terminos') {
              <a routerLink="/terminos" class="enlace-legal">Condiciones del servicio</a>
            } @else {
              <a routerLink="/privacidad" class="enlace-legal">Política de privacidad</a>
            }
          </nav>
        </div>
      </main>
    </div>
  `,
})
export class PaginaLegalComponent {
  readonly titulo = input.required<string>();
  /** The other legal page, linked at the bottom */
  readonly otra = input.required<'privacidad' | 'terminos'>();
  protected readonly nombreApp = NOMBRE_APP;
  protected readonly actualizado = FECHA_ACTUALIZACION;
}

/** Date both texts were last reviewed (shown on each page) */
export const FECHA_ACTUALIZACION = '2026-10-15';
