import { Component, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IconoComponent } from '../../compartido/icono.component';
import { AuthService, EstadoCorreo, SolicitudEnEspera } from '../../core/auth.service';
import { MarcoLoginComponent } from './marco-login.component';

/** How often the perfil (or the request's email) is re-read to see whether someone already gave access */
const REVISAR_CADA_MS = 15000;

/** Login notice once a waiting request (without a session) stopped waiting */
export function avisoTrasRevision(estado: Exclude<EstadoCorreo, 'espera'>): string {
  switch (estado) {
    case 'google':
      return 'Ya revisaron tu cuenta. Entra con Google usando este correo.';
    case 'password':
      return 'Ya revisaron tu cuenta. Entra con la contraseña que te asignaron.';
    case 'sin_acceso':
      return 'Tu solicitud no fue aprobada. Habla con tu encargado.';
    case 'nueva':
      return 'Tu solicitud ya no está registrada. Puedes enviar otra.';
  }
}

/**
 * Waiting screen of a Soporte Invitado, still without access, in two flavours:
 * - signed in (e.g. a new Google account): every 15 s (or with "Revisar ahora") the perfil is
 *   re-read. Enabling the account changes its role, which revokes its tokens: the re-read then
 *   answers 401, the interceptor drops the session and leaves a notice, and this page goes to the
 *   login so the person signs in again (`avisoTrasSesionExpirada`);
 * - without a session (account requested from the login form, which verifies no email): the
 *   request's email is re-checked with `POST /api/auth/verificar` and, once it no longer waits,
 *   this page goes to the login with a notice (`avisoTrasRevision`).
 */
@Component({
  selector: 'app-espera',
  imports: [IconoComponent, MarcoLoginComponent],
  template: `
    <app-marco-login>
      <main class="tarjeta relative z-10 w-full max-w-[22rem] px-6 pt-6 pb-5 text-center shadow-sombra-3 sm:px-7 pantalla-baja:pt-4 pantalla-baja:pb-4">
        @if (solicitud?.recien) {
          <p data-solicitud-enviada class="mb-4 flex items-center justify-center gap-1.5 rounded-control bg-ok-fondo px-3 py-2 text-[13px] font-semibold text-ok-texto pantalla-baja:mb-3" role="status">
            <app-icono nombre="check" [tamano]="16" /> Solicitud enviada
          </p>
        }
        <h1 class="flex items-center justify-center gap-2 text-lg font-bold text-acento-texto">
          <span class="flex h-7 w-7 items-center justify-center rounded-full bg-atencion-fondo text-atencion-texto" aria-hidden="true"><app-icono nombre="hora" [tamano]="16" /></span>
          Tu cuenta está en espera
        </h1>
        @if (solicitud) {
          <p class="mt-2 text-[13px] text-texto-2">
            Hola<b class="text-texto">{{ solicitud.nombre ? ' ' + solicitud.nombre : '' }}</b>. Recibimos tu solicitud, pero todavía no tienes acceso.
          </p>
          <p class="mt-1 text-[13px] text-texto-2">
            Un Encargado o la Jefatura la va a revisar. Cuando la aprueben, esta pantalla te lleva al inicio de sesión.
          </p>
        } @else {
          <p class="mt-2 text-[13px] text-texto-2">
            Hola <b class="text-texto">{{ auth.perfil()?.nombre_completo }}</b>. Ya entraste, pero todavía no tienes acceso.
          </p>
          <p class="mt-1 text-[13px] text-texto-2">
            Avisa a tu encargado para que te habilite. Cuando lo haga, toca «Revisar ahora» y vuelve a iniciar sesión si te lo pide.
          </p>
        }

        <p class="mt-4 rounded-control bg-superficie-2 px-3 py-2 text-[13px] pantalla-baja:mt-3">
          <span class="text-texto-3">Cuenta: </span><span class="font-medium break-all text-texto">{{ solicitud?.correo ?? auth.perfil()?.correo }}</span>
        </p>

        <p class="mt-3 flex items-center justify-center gap-2 text-xs text-texto-3" aria-live="polite">
          <span class="h-2 w-2 animate-pulse rounded-full bg-atencion-punto" aria-hidden="true"></span>
          {{ revisando() ? 'Revisando…' : 'Se revisa solo cada 15 segundos' }}
        </p>

        <button class="btn-primario mt-4 min-h-11 w-full justify-center pantalla-baja:mt-3" (click)="revisar()" [disabled]="revisando()"><app-icono nombre="repetir" [tamano]="16" /> Revisar ahora</button>
        @if (solicitud) {
          <button class="btn-secundario mt-2 min-h-11 w-full justify-center" (click)="usarOtroCorreo()"><app-icono nombre="anterior" [tamano]="16" /> Usar otro correo</button>
        } @else {
          <button class="btn-secundario mt-2 min-h-11 w-full justify-center" (click)="salir()"><app-icono nombre="salir" [tamano]="16" /> Cerrar sesión</button>
        }
      </main>
    </app-marco-login>
  `,
})
export class EsperaComponent implements OnInit, OnDestroy {
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  /** The request watched without a session (null = a signed-in Invitado) */
  protected readonly solicitud: SolicitudEnEspera | null = this.auth.perfil() ? null : this.auth.solicitudEnEspera();
  protected readonly revisando = signal(false);
  private intervalo: ReturnType<typeof setInterval> | null = null;

  constructor() {
    // "Solicitud enviada" shows once: a reload of this page no longer says it
    if (this.solicitud?.recien) this.auth.recordarSolicitud({ ...this.solicitud, recien: false });
  }

  ngOnInit(): void {
    this.intervalo = setInterval(() => void this.revisar(), REVISAR_CADA_MS);
  }

  ngOnDestroy(): void {
    if (this.intervalo) clearInterval(this.intervalo);
  }

  /**
   * Signed in: re-reads the perfil; with access it enters the app, without a session (role
   * changed, so the token was revoked) or deactivated it goes back to the login, which shows the
   * notice. Without a session: re-checks the request's email and goes to the login once it no
   * longer waits.
   */
  protected async revisar(): Promise<void> {
    if (this.revisando()) return;
    this.revisando.set(true);
    try {
      if (this.solicitud) {
        await this.revisarSolicitud(this.solicitud.correo);
        return;
      }
      await this.auth.recargarPerfil();
      const perfil = this.auth.perfil();
      if (!perfil?.activo) await this.salir();
      else if (!this.auth.esInvitado()) await this.router.navigateByUrl('/');
    } finally {
      this.revisando.set(false);
    }
  }

  private async revisarSolicitud(correo: string): Promise<void> {
    let estado: EstadoCorreo;
    try {
      estado = await this.auth.verificarCorreo(correo);
    } catch {
      return; // offline or the server is busy: the next check retries
    }
    if (estado === 'espera') return;
    this.auth.olvidarSolicitud();
    this.auth.dejarAvisoLogin(avisoTrasRevision(estado));
    await this.router.navigateByUrl('/login');
  }

  protected async usarOtroCorreo(): Promise<void> {
    this.auth.olvidarSolicitud();
    await this.router.navigateByUrl('/login');
  }

  protected async salir(): Promise<void> {
    await this.auth.cerrarSesion();
    await this.router.navigateByUrl('/login');
  }
}
