import { Component, DestroyRef, inject, signal } from '@angular/core';
import { NavigationCancel, NavigationEnd, NavigationError, NavigationSkipped, Router, RouterOutlet } from '@angular/router';
import { AvisoDespertarComponent } from './compartido/aviso-despertar.component';
import { NotificacionesComponent } from './compartido/notificaciones.component';
import { ConfirmacionComponent } from './compartido/confirmacion.component';
import { DEMO_BUILD } from './core/demo';

/**
 * Componente raíz: rutas + notificaciones y ventana de confirmación globales.
 * Demo build: while the first navigation waits past `esperaMs` (the guards' session check on a
 * cold-starting free backend), the page would stay blank, so the shell shows the wake notice.
 */
@Component({
  selector: 'app-root',
  imports: [RouterOutlet, AvisoDespertarComponent, NotificacionesComponent, ConfirmacionComponent],
  template: `
    @if (despertando()) {
      <div class="fixed inset-0 z-50 flex items-center justify-center bg-fondo px-4">
        <app-aviso-despertar class="block w-full max-w-[22rem]" />
      </div>
    }
    <router-outlet /><app-notificaciones /><app-confirmacion />
  `,
})
export class App {
  /** Demo build only: the first page is taking long to render */
  protected readonly despertando = signal(false);

  constructor() {
    const build = inject(DEMO_BUILD);
    if (!build.activo) return;
    const reloj = setTimeout(() => this.despertando.set(true), build.esperaMs);
    const fin = inject(Router).events.subscribe((e) => {
      if (e instanceof NavigationEnd || e instanceof NavigationCancel || e instanceof NavigationError || e instanceof NavigationSkipped) terminar();
    });
    const terminar = () => {
      clearTimeout(reloj);
      fin.unsubscribe();
      this.despertando.set(false);
    };
    inject(DestroyRef).onDestroy(terminar);
  }
}
