import { afterNextRender, Component, computed, DestroyRef, ElementRef, inject, signal, viewChild } from '@angular/core';
import { IconoComponent } from '../../compartido/icono.component';
import { AuthService } from '../../core/auth.service';
import { ConfirmacionService } from '../../core/confirmacion.service';
import { CARGAR_GIS, temaBotonGoogle } from '../../core/google-login';
import { NotificacionesService } from '../../core/notificaciones.service';
import { TemaService } from '../../core/tema.service';

/** Widest button GIS renders */
const ANCHO_MAXIMO_GOOGLE = 400;

/**
 * "Cuenta de Google" (Mi cuenta): link the session's account to a Google account so the
 * person can sign in with it even when its gmail differs from the account email, or unlink it.
 * The GIS script is loaded lazily, only while unlinked (same loader as the login page).
 */
@Component({
  selector: 'app-cuenta-google',
  imports: [IconoComponent],
  template: `
    <header class="mb-4">
      <h1 class="text-2xl font-bold">Cuenta de Google</h1>
      <p class="text-sm text-texto-2">Entra con tu cuenta de Google aunque su correo no sea el de tu usuario.</p>
    </header>

    <section class="tarjeta max-w-xl space-y-4 p-5">
      @if (googleEmail(); as email) {
        <div class="flex flex-wrap items-center gap-3">
          <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ok-fondo text-ok-texto" aria-hidden="true">
            <app-icono nombre="check" [tamano]="20" />
          </span>
          <div class="min-w-0 flex-1">
            <p class="text-sm text-texto-2">Vinculada a</p>
            <p class="font-semibold break-all" data-google-email>{{ email }}</p>
          </div>
        </div>
        <p class="text-sm text-texto-2">Puedes iniciar sesión con el botón «Acceder con Google» usando esa cuenta.</p>
        <button class="btn-secundario min-h-11" (click)="desvincular()" [disabled]="ocupado()">
          <app-icono nombre="eliminar" [tamano]="16" /> Desvincular
        </button>
      } @else {
        <p class="text-sm">No tienes una cuenta de Google vinculada.</p>
        @switch (google()) {
          @case ('no_disponible') {
            <p class="rounded-control bg-superficie-2 px-3 py-2 text-sm text-texto-2">Vincular con Google no está disponible en este momento.</p>
          }
          @default {
            <p class="text-sm text-texto-2">Elige la cuenta de Google que quieres usar para entrar.</p>
            <div #botonGoogle data-boton-google class="flex min-h-11 justify-start" [class.invisible]="google() === 'cargando'"></div>
          }
        }
      }
      @if (error()) {
        <p class="rounded-control bg-critico-fondo px-3 py-2 text-sm text-critico-texto" role="alert">{{ error() }}</p>
      }
    </section>
  `,
})
export class CuentaGoogleComponent {
  private readonly auth = inject(AuthService);
  private readonly notificaciones = inject(NotificacionesService);
  private readonly confirmacion = inject(ConfirmacionService);
  private readonly tema = inject(TemaService);
  private readonly cargarGis = inject(CARGAR_GIS);
  private readonly botonGoogle = viewChild<ElementRef<HTMLDivElement>>('botonGoogle');
  private destruido = false;

  protected readonly googleEmail = computed(() => this.auth.perfil()?.google_email ?? null);
  /** Google button: loading the script, shown, or unavailable (disabled, offline) */
  protected readonly google = signal<'cargando' | 'listo' | 'no_disponible'>('cargando');
  protected readonly ocupado = signal(false);
  protected readonly error = signal('');

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.destruido = true));
    afterNextRender(() => void this.prepararGoogle());
  }

  /** Renders the official button (only while unlinked); its credential links the account */
  private async prepararGoogle(): Promise<void> {
    if (this.googleEmail()) return;
    const config = await this.auth.configLogin();
    if (this.destruido) return;
    if (!config.googleHabilitado) {
      this.google.set('no_disponible');
      return;
    }
    try {
      const gis = await this.cargarGis();
      const contenedor = this.botonGoogle()?.nativeElement;
      if (this.destruido || !contenedor) return;
      gis.initialize({
        client_id: config.googleClientId,
        callback: (respuesta) => void this.vincular(respuesta.credential),
        auto_select: false,
        cancel_on_tap_outside: true,
        context: 'use',
      });
      gis.renderButton(contenedor, {
        type: 'standard',
        theme: temaBotonGoogle(this.tema.modo() === 'oscuro'),
        size: 'large',
        text: 'continue_with',
        shape: 'rectangular',
        logo_alignment: 'left',
        width: Math.min(contenedor.clientWidth || ANCHO_MAXIMO_GOOGLE, ANCHO_MAXIMO_GOOGLE),
        locale: 'es',
      });
      this.google.set('listo');
    } catch {
      this.google.set('no_disponible');
    }
  }

  private async vincular(credencial: string | undefined): Promise<void> {
    if (!credencial) {
      this.error.set('No se pudo vincular tu cuenta de Google.');
      return;
    }
    if (this.ocupado()) return;
    this.ocupado.set(true);
    this.error.set('');
    try {
      await this.auth.vincularGoogle(credencial);
      this.notificaciones.exito('Cuenta de Google vinculada. Ya puedes entrar con ella.');
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'No se pudo vincular tu cuenta de Google.');
    } finally {
      this.ocupado.set(false);
    }
  }

  protected async desvincular(): Promise<void> {
    const email = this.googleEmail();
    if (!email) return;
    const confirmado = await this.confirmacion.pedir({
      titulo: '¿Desvincular tu cuenta de Google?',
      mensaje: `Ya no podrás entrar con ${email} (salvo que sea el correo de tu usuario).`,
      aceptar: 'Desvincular',
      peligro: false,
    });
    if (!confirmado) return;
    this.ocupado.set(true);
    this.error.set('');
    try {
      await this.auth.desvincularGoogle();
      this.notificaciones.exito('Cuenta de Google desvinculada.');
      // Back to unlinked: render the button so it can be linked again
      this.google.set('cargando');
      setTimeout(() => void this.prepararGoogle());
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'No se pudo desvincular tu cuenta de Google.');
    } finally {
      this.ocupado.set(false);
    }
  }
}
