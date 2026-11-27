import { Component } from '@angular/core';
import { NOMBRE_APP } from '../../core/marca';
import { PaginaLegalComponent } from './pagina-legal.component';

/** Public privacy policy (no session needed; required to publish the Google sign-in) */
@Component({
  selector: 'app-privacidad',
  imports: [PaginaLegalComponent],
  template: `
    <app-pagina-legal titulo="Política de privacidad" otra="terminos">
      <p>Esta política explica qué datos usa la {{ nombreApp }}, el sistema interno del Departamento de Sistemas de la Universidad Privada Domingo Savio (Santa Cruz), y para qué.</p>

      <section>
        <h2>Inicio de sesión con Google</h2>
        <p>Si inicias sesión con Google, el sistema solo recibe tu nombre, correo y un identificador de tu cuenta de Google. Se usan únicamente para identificarte y vincularte a tu cuenta del sistema.</p>
        <p>Estos datos no se publican, no se comparten con terceros y no se usan con fines comerciales.</p>
      </section>

      <section>
        <h2>Solicitud de cuenta</h2>
        <p>Si solicitas una cuenta desde el inicio de sesión, el sistema guarda tu nombre, tu correo y el motivo que escribas. Los ve solo el personal que revisa las solicitudes (Encargados y Jefatura) para decidir si te da acceso.</p>
      </section>

      <section>
        <h2>Datos del trabajo</h2>
        <p>El sistema guarda los datos operativos del trabajo: atenciones, turnos, inventario, actas, fotos de cierre y firmas. Se usan solo para la gestión interna del Departamento de Sistemas.</p>
      </section>

      <section>
        <h2>Almacenamiento y conservación</h2>
        <p>Los datos se guardan en servidores de la universidad, con copias de respaldo.</p>
        <ul>
          <li>Fotos de cierre de turno: 30 días.</li>
          <li>Fotos de objetos perdidos: 9 meses.</li>
          <li>Respaldos de la base de datos: los últimos 7 diarios y 4 semanales.</li>
        </ul>
      </section>

      <section>
        <h2>Baja de tu cuenta</h2>
        <p>Puedes desvincular tu cuenta de Google desde <strong>Mi cuenta → Cuenta de Google</strong>. Para dar de baja o eliminar tu cuenta, pídelo a la Jefatura de Sistemas.</p>
      </section>

      <section>
        <h2>Contacto</h2>
        <p>Jefatura de Sistemas UPDS, Departamento de Sistemas, Universidad Privada Domingo Savio (Santa Cruz).</p>
      </section>
    </app-pagina-legal>
  `,
})
export class PrivacidadComponent {
  protected readonly nombreApp = NOMBRE_APP;
}
