import { Component } from '@angular/core';
import { NOMBRE_APP } from '../../core/marca';
import { PaginaLegalComponent } from './pagina-legal.component';

/** Public terms of service (no session needed; required to publish the Google sign-in) */
@Component({
  selector: 'app-terminos',
  imports: [PaginaLegalComponent],
  template: `
    <app-pagina-legal titulo="Condiciones del servicio" otra="privacidad">
      <p>La {{ nombreApp }} es un sistema de uso interno del Departamento de Sistemas de la Universidad Privada Domingo Savio (Santa Cruz), para personal autorizado: técnicos, auxiliares, encargados, jefatura y decanato.</p>

      <section>
        <h2>Acceso y cuentas</h2>
        <ul>
          <li>Las cuentas son personales: no compartas tu acceso.</li>
          <li>El acceso lo habilita la Jefatura o el Encargado. Las cuentas nuevas quedan en espera hasta que se les asigne un rol.</li>
          <li>La Jefatura puede desactivar cuentas.</li>
        </ul>
      </section>

      <section>
        <h2>Uso del sistema</h2>
        <ul>
          <li>Usa el sistema solo para tareas del Departamento de Sistemas.</li>
          <li>Registra información veraz.</li>
        </ul>
      </section>

      <section>
        <h2>Disponibilidad</h2>
        <p>El sistema se ofrece sin garantías de disponibilidad continua: puede haber interrupciones por mantenimiento o fallas.</p>
      </section>
    </app-pagina-legal>
  `,
})
export class TerminosComponent {
  protected readonly nombreApp = NOMBRE_APP;
}
