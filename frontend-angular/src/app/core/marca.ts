import { Injectable, inject } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { RolSoporte } from './modelos';

/**
 * Product identity. The app unifies Soporte técnico and Laboratorios/Auxiliares,
 * so the name is neutral; rename the product here only.
 * (`src/index.html` keeps a static copy for the first paint, before Angular boots.)
 */
export const NOMBRE_APP = 'Plataforma de operaciones';

/** Login tagline: both systems live behind the same login */
export const LEMA_APP = 'Soporte técnico, laboratorios y auxiliares';

/** Institutional UPDS motto (login, under the card) */
export const LEMA_UPDS = 'Profesionales más humanos';

/** Team and campus that run this deployment: login corner badge and sidebar footer */
export const EQUIPO_SEDE = 'UPDS Sistemas';
export const SEDE = 'Sede Santa Cruz';
/** Short form for narrow screens */
export const SEDE_CORTA = 'Sede SCZ';

/** Sidebar and mobile-header subtitle: the system the session's role works in */
export function subtituloRol(role: RolSoporte): string {
  switch (role) {
    case 'Tecnico':
      return 'Soporte técnico';
    case 'Decano':
    case 'Jefe':
      return 'Laboratorios y soporte';
    default:
      return 'Laboratorios y auxiliares';
  }
}

/** Browser tab title: "<route title> · Plataforma de operaciones" (just the app name without a route title) */
@Injectable({ providedIn: 'root' })
export class TituloAppStrategy extends TitleStrategy {
  private readonly title = inject(Title);

  override updateTitle(snapshot: RouterStateSnapshot): void {
    const pagina = this.buildTitle(snapshot);
    this.title.setTitle(pagina ? `${pagina} · ${NOMBRE_APP}` : NOMBRE_APP);
  }
}
