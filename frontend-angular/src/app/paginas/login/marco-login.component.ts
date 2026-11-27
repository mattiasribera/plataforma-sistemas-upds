import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { EQUIPO_SEDE, LEMA_UPDS, SEDE, SEDE_CORTA } from '../../core/marca';

/**
 * Shared frame of the screens outside the app shell (login, `/espera`): the UPDS blue backdrop
 * with drifting dots (DESIGN.md §5), the campus tab pinned to the top-right corner, the projected
 * card centred, the handwritten slogan under it and the legal links at the bottom. Short desktop
 * windows compact it (`pantalla-baja`) so it never scrolls.
 */
@Component({
  selector: 'app-marco-login',
  imports: [RouterLink],
  host: { class: 'block' },
  template: `
    <!-- Text is not selectable here (only what the person types in the fields) -->
    <div class="fondo-login relative flex min-h-dvh flex-col items-center justify-center gap-4 overflow-hidden px-4 pt-20 pb-14 select-none sm:pt-8 pantalla-baja:gap-2.5 pantalla-baja:pt-4 pantalla-baja:pb-11 [&_input]:select-text [&_textarea]:select-text">
      <div class="fondo-login-cielo" aria-hidden="true"></div>
      <div class="fondo-login-esfera top-[8%] left-[6%] h-64 w-64" aria-hidden="true"></div>
      <div class="fondo-login-esfera top-[18%] right-[10%] h-40 w-40 [animation-delay:-5s]" aria-hidden="true"></div>
      <div class="fondo-login-esfera top-[55%] left-[14%] h-28 w-28 [animation-delay:-9s]" aria-hidden="true"></div>
      <div class="fondo-login-piso" aria-hidden="true"></div>

      <!-- Campus tab: pinned to the top-right corner, white with a curved inner corner -->
      <p data-sede class="fixed top-0 right-0 z-20 flex items-center gap-2.5 rounded-bl-[30px] bg-superficie py-2.5 pr-4 pl-6 shadow-sombra-2 sm:gap-3 sm:rounded-bl-[40px] sm:py-3 sm:pr-6 sm:pl-9"
         [attr.aria-label]="equipoSede + ', ' + sede">
        <img src="logotipo-upds.png" alt="" width="65" height="17" class="logotipo-upds h-4 w-auto sm:h-[22px]">
        <span class="h-7 w-px bg-borde-fuerte sm:h-8" aria-hidden="true"></span>
        <span class="text-left leading-tight" aria-hidden="true">
          <b class="block font-titulo text-xs font-semibold text-acento-texto">Sistemas</b>
          <span class="text-[11px] text-texto-2"><span class="sm:hidden">{{ sedeCorta }}</span><span class="hidden sm:inline">{{ sede }}</span></span>
        </span>
      </p>

      <ng-content />

      <!-- The UPDS slogan as the manual draws it: handwritten, with the "+" in celeste -->
      <p data-eslogan class="relative z-10 font-eslogan text-[21px] text-white sm:text-[26px] pantalla-baja:text-[21px]" [attr.aria-label]="lemaUpds">
        <span aria-hidden="true">Profesionales <b class="font-bold text-identidad-celeste">+</b> humanos</span>
      </p>

      <nav data-enlaces-legales class="absolute inset-x-0 bottom-3 z-10 flex justify-center gap-4 text-xs" aria-label="Páginas legales">
        <a routerLink="/privacidad" class="inline-flex min-h-8 items-center font-medium text-white/80 hover:text-white hover:underline pointer-coarse:min-h-11">Política de privacidad</a>
        <a routerLink="/terminos" class="inline-flex min-h-8 items-center font-medium text-white/80 hover:text-white hover:underline pointer-coarse:min-h-11">Condiciones del servicio</a>
      </nav>
    </div>
  `,
})
export class MarcoLoginComponent {
  protected readonly lemaUpds = LEMA_UPDS;
  protected readonly equipoSede = EQUIPO_SEDE;
  protected readonly sede = SEDE;
  protected readonly sedeCorta = SEDE_CORTA;
}
