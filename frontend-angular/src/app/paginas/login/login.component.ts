import { NgTemplateOutlet } from '@angular/common';
import { afterNextRender, Component, computed, DestroyRef, ElementRef, inject, Injector, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { IconoComponent } from '../../compartido/icono.component';
import { destinoDeParametros } from '../../core/volver';
import { AuthService, EstadoCorreo } from '../../core/auth.service';
import { CARGAR_GIS, ConfigLogin, temaBotonGoogle } from '../../core/google-login';
import { DEMO_BUILD, RolDemo, ROLES_DEMO } from '../../core/demo';
import { TemaService } from '../../core/tema.service';
import { NOMBRE_APP } from '../../core/marca';
import { MarcoLoginComponent } from './marco-login.component';

/** Widest Sign in with Google button GIS renders */
const ANCHO_MAXIMO_GOOGLE = 400;
const CORREO_VALIDO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NOMBRE_MINIMO = 3;

/** Screens of the login card; the email step decides which one comes next */
export type PasoLogin = 'correo' | 'clave' | 'google' | 'sin-acceso' | 'nueva' | 'solicitud' | 'recuperar';

/** A waiting email (`espera`) leaves the card for the shared waiting screen `/espera` */
export const PASO_DE_ESTADO: Record<Exclude<EstadoCorreo, 'espera'>, PasoLogin> = {
  password: 'clave',
  google: 'google',
  sin_acceso: 'sin-acceso',
  nueva: 'nueva',
};

/** Steps that show the official Google button under the card content */
const PASOS_CON_GOOGLE: readonly PasoLogin[] = ['correo', 'google'];

/**
 * Login screen, email first: the backend says what the email needs (`POST /api/auth/verificar`)
 * and the card moves to the password, a "sign in with Google" hint, a waiting/no-access notice or
 * the account request form. "Sign in with Google" shows on the email step when the backend
 * enables it; the GIS script loads only here and, if it cannot load (offline), the button simply
 * stays hidden. The backdrop, campus tab, slogan and legal links come from `app-marco-login`,
 * shared with `/espera`.
 */
@Component({
  selector: 'app-login',
  imports: [FormsModule, NgTemplateOutlet, IconoComponent, MarcoLoginComponent],
  template: `
    <app-marco-login>
      <main class="tarjeta relative z-10 w-full max-w-[22rem] px-6 pt-6 pb-5 text-center shadow-sombra-3 sm:px-7 pantalla-baja:pt-4 pantalla-baja:pb-4">
        @switch (paso()) {
          @case ('correo') {
            <img src="isologo-upds.png" alt="Universidad Privada Domingo Savio" width="104" height="104" class="logotipo-upds mx-auto mb-3 h-auto w-[104px] pantalla-baja:mb-2 pantalla-baja:w-[76px]">
            <h1 class="text-lg font-bold text-acento-texto">{{ nombreApp }}</h1>
            <p class="mt-0.5 mb-4 text-[13px] text-texto-2 pantalla-baja:mb-3">Inicia sesión para continuar</p>
            @if (despertando()) {
              <p data-despertando class="mb-3 flex gap-2 rounded-control bg-acento-suave px-3 py-2 text-left text-xs text-acento-texto" role="status">
                <app-icono nombre="info" [tamano]="16" class="mt-px shrink-0" />
                <span>Despertando la demo… El servidor gratuito se apaga cuando nadie lo usa y tarda hasta un minuto en arrancar.
                  <b data-cuenta-regresiva class="block font-semibold">{{ segundosRestantes() > 0 ? 'Tiempo estimado: ' + segundosRestantes() + ' s' : 'Ya casi está…' }}</b></span>
              </p>
            }
            @if (demo()) {
              <section data-demo-login class="mb-4 rounded-control border border-borde bg-superficie-2 p-3 text-left" aria-labelledby="titulo-demo">
                <h2 id="titulo-demo" class="text-[13px] font-semibold text-acento-texto">Demo: entra con un clic</h2>
                <p class="mt-0.5 text-xs text-texto-2">Datos inventados; se reinician cada noche.</p>
                <div class="mt-2 grid grid-cols-2 gap-2">
                  @for (r of rolesDemo; track r.rol) {
                    <button type="button" class="btn-secundario min-h-11 justify-center text-[13px]" [disabled]="cargando()" (click)="entrarDemo(r.rol)">Entrar como {{ r.texto }}</button>
                  }
                </div>
              </section>
            }
            @if (aviso()) {
              <p data-aviso-login class="mb-3 rounded-control bg-acento-suave px-3 py-2 text-left text-sm text-acento-texto" role="status">{{ aviso() }}</p>
            }
            <form class="text-left" (ngSubmit)="continuar()" novalidate>
              <label class="etiqueta" for="correo">Correo electrónico</label>
              <input id="correo" data-foco class="campo placeholder:text-[13px]" type="email" name="correo" [(ngModel)]="correo" autocomplete="username" maxlength="120"
                     placeholder="nombre@upds.edu.bo o nombre@gmail.com" [attr.aria-invalid]="error() ? true : null" [attr.aria-describedby]="error() ? 'error-login' : null">
              <button class="btn-primario mt-3 min-h-11 w-full justify-center" type="submit" [disabled]="cargando()">{{ cargando() ? 'Verificando…' : 'Continuar' }}</button>
            </form>
          }

          @case ('clave') {
            <img src="isologo-upds.png" alt="Universidad Privada Domingo Savio" width="68" height="68" class="logotipo-upds mx-auto mb-2.5 h-auto w-[68px] pantalla-baja:w-[56px]">
            <h1 class="text-lg font-bold text-acento-texto">Ingresa tu contraseña</h1>
            <ng-container [ngTemplateOutlet]="chipCorreo" />
            <form class="text-left" (ngSubmit)="ingresar()" novalidate>
              <label class="etiqueta" for="password">Contraseña</label>
              <div class="relative">
                <input id="password" data-foco class="campo pr-20" [type]="verClave() ? 'text' : 'password'" name="password" [(ngModel)]="password" autocomplete="current-password" maxlength="72"
                       [attr.aria-invalid]="error() ? true : null" [attr.aria-describedby]="error() ? 'error-login' : null">
                <button type="button" class="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-md px-2 py-1 font-titulo text-xs font-semibold text-acento-texto hover:bg-superficie-3 pointer-coarse:min-h-11"
                        [attr.aria-pressed]="verClave()" (click)="verClave.set(!verClave())">{{ verClave() ? 'Ocultar' : 'Mostrar' }}</button>
              </div>
              <p class="mt-1.5 text-right"><button type="button" class="enlace-legal text-xs" (click)="irA('recuperar')">¿Olvidaste tu contraseña?</button></p>
              <button class="btn-primario mt-2 min-h-11 w-full justify-center" type="submit" [disabled]="cargando()">{{ cargando() ? 'Ingresando…' : 'Ingresar' }}</button>
            </form>
          }

          @case ('google') {
            <img src="isologo-upds.png" alt="Universidad Privada Domingo Savio" width="68" height="68" class="logotipo-upds mx-auto mb-2.5 h-auto w-[68px] pantalla-baja:w-[56px]">
            <h1 data-foco tabindex="-1" class="text-lg font-bold text-acento-texto">Entra con Google</h1>
            <ng-container [ngTemplateOutlet]="chipCorreo" />
            <p class="text-[13px] text-texto-2">Esta cuenta no tiene contraseña: inicia sesión con el botón de Google usando este correo.</p>
            <p class="mt-2 text-xs text-texto-3">Si no puedes usar Google, pide a la Jefatura que te asigne una contraseña.</p>
          }

          @case ('sin-acceso') {
            <div class="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-critico-fondo text-critico-texto" aria-hidden="true"><app-icono nombre="candado" [tamano]="22" /></div>
            <h1 data-foco tabindex="-1" class="text-lg font-bold text-acento-texto">Este correo no tiene acceso</h1>
            <p class="mt-1 text-[13px] text-texto-2"><b class="break-all text-texto">{{ correo }}</b> no puede entrar al sistema. Habla con tu Encargado o con la Jefatura.</p>
            <button type="button" class="btn-secundario mt-4 min-h-11 w-full justify-center" (click)="cambiarCorreo()">Usar otro correo</button>
          }

          @case ('nueva') {
            <div class="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-acento-suave text-acento-texto" aria-hidden="true"><app-icono nombre="cuentas" [tamano]="22" /></div>
            <h1 data-foco tabindex="-1" class="text-lg font-bold text-acento-texto">No encontramos una cuenta</h1>
            <p class="mt-1 text-[13px] text-texto-2">No hay ninguna cuenta con<br><b class="break-all text-texto">{{ correo }}</b></p>
            <p class="mt-3 flex gap-2 rounded-control bg-acento-suave px-3 py-2 text-left text-xs text-acento-texto">
              <app-icono nombre="info" [tamano]="16" class="mt-px shrink-0" />
              <span>{{ nombreApp }} es de acceso restringido. Puedes solicitar una cuenta y el área de Sistemas la va a revisar.</span>
            </p>
            <button type="button" class="btn-primario mt-4 min-h-11 w-full justify-center" (click)="irA('solicitud')">Solicitar una cuenta</button>
            <p class="mt-2"><button type="button" class="enlace-legal text-[13px]" (click)="cambiarCorreo()">Probar con otro correo</button></p>
          }

          @case ('solicitud') {
            <h1 data-foco tabindex="-1" class="text-lg font-bold text-acento-texto">Solicitar una cuenta</h1>
            <p class="mt-0.5 mb-4 text-[13px] text-texto-2">Un Encargado o la Jefatura va a revisar tu solicitud.</p>
            <form class="space-y-3 text-left" (ngSubmit)="enviarSolicitud()" novalidate>
              <div>
                <label class="etiqueta" for="nombre">Nombre completo</label>
                <input id="nombre" class="campo" type="text" name="nombre" [(ngModel)]="nombre" autocomplete="name" maxlength="120"
                       [attr.aria-invalid]="error() ? true : null" [attr.aria-describedby]="error() ? 'error-login' : null">
              </div>
              <div>
                <label class="etiqueta" for="correo-solicitud">Correo electrónico</label>
                <input id="correo-solicitud" class="campo bg-superficie-2 text-texto-2" type="email" name="correo-solicitud" [value]="correo" readonly>
              </div>
              <div>
                <label class="etiqueta" for="motivo">Motivo <span class="font-normal text-texto-3">(opcional)</span></label>
                <textarea id="motivo" class="campo min-h-16 resize-y" name="motivo" [(ngModel)]="motivo" rows="2" maxlength="500" placeholder="¿Para qué necesitas acceso?"></textarea>
              </div>
              <button class="btn-primario min-h-11 w-full justify-center" type="submit" [disabled]="cargando()">{{ cargando() ? 'Enviando…' : 'Enviar solicitud' }}</button>
            </form>
            <p class="mt-2"><button type="button" class="enlace-legal text-[13px]" (click)="irA('nueva')">Volver</button></p>
          }

          @case ('recuperar') {
            <img src="isologo-upds.png" alt="Universidad Privada Domingo Savio" width="68" height="68" class="logotipo-upds mx-auto mb-2.5 h-auto w-[68px] pantalla-baja:w-[56px]">
            <h1 data-foco tabindex="-1" class="text-lg font-bold text-acento-texto">Recuperar contraseña</h1>
            <p class="mt-1 text-[13px] text-texto-2">Pide a la Jefatura que restablezca la contraseña de <b class="break-all text-texto">{{ correo }}</b> desde Usuarios.</p>
            <p class="mt-2 text-xs text-texto-3">Si tu correo es de Google, también puedes entrar con el botón de Google.</p>
            <button type="button" class="btn-secundario mt-4 min-h-11 w-full justify-center" (click)="irA('clave')">Volver</button>
          }
        }

        <!-- Official Google button: rendered once, shown on the email and "Entra con Google" steps -->
        @if (google() !== 'oculto') {
          <div data-google-login class="mt-4 pantalla-baja:mt-3" [class.hidden]="!conGoogle()" [class.invisible]="google() === 'cargando'">
            @if (paso() === 'correo') {
              <div class="mb-4 flex items-center gap-3 text-xs text-texto-3 pantalla-baja:mb-3" aria-hidden="true">
                <span class="h-px flex-1 bg-borde"></span>o<span class="h-px flex-1 bg-borde"></span>
              </div>
            }
            <div #botonGoogle class="flex min-h-11 justify-center"></div>
          </div>
        }

        @if (error()) {
          <p id="error-login" class="mt-3 rounded-control bg-critico-fondo px-3 py-2 text-left text-sm text-critico-texto" role="alert">{{ error() }}</p>
        }

        @if (paso() === 'correo') {
          <p class="mt-4 text-xs text-texto-3 pantalla-baja:mt-3">¿Problemas para ingresar? Habla con el área de Sistemas.</p>
        }
      </main>
    </app-marco-login>

    <!-- Chosen email, to go back and use another one -->
    <ng-template #chipCorreo>
      <button type="button" class="mx-auto mt-1.5 mb-4 inline-flex max-w-full items-center gap-1.5 rounded-full border border-borde-fuerte px-3 py-1 text-[13px] text-texto hover:border-acento pointer-coarse:min-h-11"
              (click)="cambiarCorreo()" title="Usar otro correo" [attr.aria-label]="'Usar otro correo (ahora ' + correo + ')'">
        <app-icono nombre="anterior" [tamano]="14" class="shrink-0 text-acento-texto" /><span class="truncate">{{ correo }}</span>
      </button>
    </ng-template>
  `,
})
export class LoginComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly ruta = inject(ActivatedRoute);
  private readonly tema = inject(TemaService);
  private readonly cargarGis = inject(CARGAR_GIS);
  private readonly demoBuild = inject(DEMO_BUILD);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destruido = signal(false);
  private readonly botonGoogle = viewChild<ElementRef<HTMLDivElement>>('botonGoogle');
  protected readonly nombreApp = NOMBRE_APP;

  protected correo = '';
  protected password = '';
  protected nombre = '';
  protected motivo = '';
  protected readonly paso = signal<PasoLogin>('correo');
  protected readonly verClave = signal(false);
  protected readonly cargando = signal(false);
  protected readonly error = signal('');
  /** Notice left by the previous session (e.g. "Ya revisaron tu cuenta…"), shown once */
  protected readonly aviso = signal(this.auth.tomarAvisoLogin());
  /** Google button: hidden (disabled, offline or not yet known), loading the script, or shown */
  protected readonly google = signal<'oculto' | 'cargando' | 'listo'>('oculto');
  protected readonly conGoogle = computed(() => PASOS_CON_GOOGLE.includes(this.paso()));
  /** Portfolio demo backend: one-click sign-in buttons on the email step */
  protected readonly demo = signal(false);
  /** Demo build only: the login config is taking long (a cold-starting free backend) */
  protected readonly despertando = signal(false);
  /** Estimated seconds left while the demo wakes up; 0 means "almost ready" */
  protected readonly segundosRestantes = signal(0);
  private relojDespertar: ReturnType<typeof setTimeout> | undefined;
  private cuentaRegresiva: ReturnType<typeof setInterval> | undefined;
  protected readonly rolesDemo = ROLES_DEMO;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.destruido.set(true);
      this.dejarDeDespertar();
    });
    afterNextRender(() => void this.prepararGoogle());
  }

  /** Moves the card to another step and puts the focus on its first field or title */
  protected irA(paso: PasoLogin): void {
    this.error.set('');
    this.paso.set(paso);
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>('[data-foco]')?.focus(), { injector: this.injector });
  }

  protected cambiarCorreo(): void {
    this.password = '';
    this.verClave.set(false);
    this.irA('correo');
  }

  /** Email step: asks the backend what this email needs and moves to that step */
  protected async continuar(): Promise<void> {
    const correo = this.correo.trim();
    if (!CORREO_VALIDO.test(correo)) {
      this.error.set('Ingresa un correo válido.');
      return;
    }
    if (this.cargando()) return;
    this.cargando.set(true);
    this.error.set('');
    try {
      const estado = await this.auth.verificarCorreo(correo);
      this.correo = correo;
      this.password = '';
      this.verClave.set(false);
      if (estado === 'espera') await this.irAEspera(null, false);
      else this.irA(PASO_DE_ESTADO[estado]);
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'No se pudo revisar tu correo.');
    } finally {
      this.cargando.set(false);
    }
  }

  /** Valida credenciales y entra al sistema */
  protected async ingresar(): Promise<void> {
    if (!this.password) {
      this.error.set('Ingresa tu contraseña.');
      return;
    }
    await this.entrar(() => this.auth.iniciarSesion(this.correo, this.password));
  }

  /** Portfolio demo: signs in as the seeded account of `rol` */
  protected entrarDemo(rol: RolDemo): Promise<void> {
    return this.entrar(() => this.auth.iniciarSesionDemo(rol));
  }

  /** Sends the account request; the account waits as Invitado until someone enables it */
  protected async enviarSolicitud(): Promise<void> {
    if (this.nombre.trim().replace(/\s+/g, ' ').length < NOMBRE_MINIMO) {
      this.error.set('Ingresa tu nombre completo.');
      return;
    }
    if (this.cargando()) return;
    this.cargando.set(true);
    this.error.set('');
    try {
      await this.auth.solicitarCuenta({ correo: this.correo, nombre: this.nombre, motivo: this.motivo });
      await this.irAEspera(this.nombre.trim().replace(/\s+/g, ' '), true);
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'No se pudo enviar tu solicitud.');
    } finally {
      this.cargando.set(false);
    }
  }

  /** Hands a waiting request (no session) to the shared waiting screen, which keeps checking its email */
  private async irAEspera(nombre: string | null, recien: boolean): Promise<void> {
    this.auth.recordarSolicitud({ correo: this.correo, nombre, recien });
    await this.router.navigateByUrl('/espera');
  }

  /** Resolves once Angular has rendered the pending changes (e.g. the Google container) */
  private trasRenderizar(): Promise<void> {
    return new Promise((listo) => afterNextRender(() => listo(), { injector: this.injector }));
  }

  /** Callback of the Google button: the ID token goes to the backend */
  private async conCredencialGoogle(credencial: string | undefined): Promise<void> {
    if (!credencial) {
      this.error.set('No se pudo iniciar sesión con Google.');
      return;
    }
    await this.entrar(() => this.auth.iniciarSesionConGoogle(credencial));
  }

  /** Runs a login flavour, then goes back to the page that sent us here */
  private async entrar(iniciar: () => Promise<void>): Promise<void> {
    if (this.cargando()) return;
    this.cargando.set(true);
    this.error.set('');
    try {
      await iniciar();
      this.auth.olvidarSolicitud();
      // Back to the page that sent us here (e.g. a PC's QR scanned while logged out)
      const volver = destinoDeParametros(this.ruta.snapshot.queryParamMap);
      await this.router.navigateByUrl(this.auth.esInvitado() ? '/espera' : (volver ?? '/'));
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'No se pudo iniciar sesión.');
    } finally {
      this.cargando.set(false);
    }
  }

  /**
   * Login config of a demo build: it waits for a free backend that may be cold-starting: after a
   * moment it says so with an estimated countdown, and it keeps retrying a failed request (e.g. a
   * proxy timeout) every `pausaMs` until the backend answers, which enables the demo sign-in.
   */
  private async leerConfigDemo(): Promise<ConfigLogin> {
    this.relojDespertar = setTimeout(() => this.empezarADespertar(), this.demoBuild.esperaMs);
    try {
      for (let intento = 0; ; intento++) {
        try {
          return await this.auth.configLoginEstricta();
        } catch {
          if (intento >= this.demoBuild.reintentos || this.destruido()) return this.auth.configLogin();
          this.empezarADespertar();
          await new Promise((listo) => setTimeout(listo, this.demoBuild.pausaMs));
        }
      }
    } finally {
      this.dejarDeDespertar();
    }
  }

  /** Shows the wake-up notice and starts its countdown (once) */
  private empezarADespertar(): void {
    clearTimeout(this.relojDespertar);
    if (this.despertando() || this.destruido()) return;
    this.despertando.set(true);
    this.segundosRestantes.set(this.demoBuild.cuentaRegresivaS);
    this.cuentaRegresiva = setInterval(() => {
      const quedan = this.segundosRestantes() - 1;
      this.segundosRestantes.set(Math.max(quedan, 0));
      if (quedan <= 0) clearInterval(this.cuentaRegresiva);
    }, 1000);
  }

  /** Hides the wake-up notice and clears its timers */
  private dejarDeDespertar(): void {
    clearTimeout(this.relojDespertar);
    clearInterval(this.cuentaRegresiva);
    this.despertando.set(false);
  }

  /** Shows the official Google button when the backend enables it and the GIS script loads */
  private async prepararGoogle(): Promise<void> {
    // Outside a demo build, the very same single request as always.
    const config = await (this.demoBuild.activo ? this.leerConfigDemo() : this.auth.configLogin());
    if (this.destruido()) return;
    this.demo.set(config.demo === true);
    if (!config.googleHabilitado) return;
    this.google.set('cargando');
    try {
      // Wait for the button's container to render: after a logout the GIS script is already
      // loaded and resolves at once, before the 'cargando' block exists in the DOM.
      const [gis] = await Promise.all([this.cargarGis(), this.trasRenderizar()]);
      const contenedor = this.botonGoogle()?.nativeElement;
      if (this.destruido()) return;
      if (!contenedor) {
        this.google.set('oculto');
        return;
      }
      gis.initialize({
        client_id: config.googleClientId,
        callback: (respuesta) => void this.conCredencialGoogle(respuesta.credential),
        auto_select: false,
        cancel_on_tap_outside: true,
        context: 'signin',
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
      // Offline or blocked: the email form keeps working on its own
      this.google.set('oculto');
    }
  }
}
