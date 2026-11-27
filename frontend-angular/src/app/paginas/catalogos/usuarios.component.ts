import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { ResaltarDirective } from '../../compartido/resaltar.directive';
import { ResaltadoService } from '../../core/resaltado.service';
import { BotonGuardarDirective } from '../../compartido/boton-guardar.directive';
import { confirmarGuardado } from '../../compartido/guardado';
import { FormsModule } from '@angular/forms';
import { normalizar } from '../../compartido/buscador.component';
import { IconoComponent } from '../../compartido/icono.component';
import { AccionesFilaComponent } from '../../compartido/acciones-fila.component';
import { InterruptorBarra } from '../../compartido/barra-filtros';
import { BarraFiltrosComponent } from '../../compartido/barra-filtros.component';
import { ModalComponent } from '../../compartido/modal.component';
import { PageHeaderComponent } from '../../compartido/page-header.component';
import { AuthService } from '../../core/auth.service';
import { ConfirmacionService } from '../../core/confirmacion.service';
import { RolSoporte, UsuarioSistema } from '../../core/modelos';
import { NotificacionesService } from '../../core/notificaciones.service';
import { AlcanceUsuarios, CambiosUsuario, UsuarioEquipo, UsuariosService } from '../../core/usuarios.service';
import { PermisosUsuarioComponent } from './permisos-usuario.component';
import { accionesDe, muestraSinCuenta, opcionesRol, puedeAlternarActivo, rolesNuevos, soloEquipo } from './usuarios-reglas';

/** Page subtitle per scope */
const DESCRIPCION: Record<AlcanceUsuarios['alcance'], string> = {
  admin: 'Jefe: todo · Encargado/Decano: horarios académicos · Encargado/Auxiliar/Técnico: atenciones y PCs · Invitado: sin acceso.',
  lector: 'Solo lectura.',
  encargado: 'Encargados, auxiliares y cuentas en espera. Puedes crear auxiliares, dar acceso a un invitado como auxiliar y cambiar entre auxiliar y encargado.',
  equipo: 'Encargados y auxiliares del equipo.',
};

/** Formulario de usuario nuevo */
interface FormUsuario {
  nombre: string;
  correo: string;
  password: string;
  role: Exclude<RolSoporte, 'Invitado'>;
}

/**
 * User management page (`/usuarios`), one page for every role that reaches it. The API
 * scopes it (`services/politica_usuarios.py`) and returns, per row, what the session may do:
 * the Jefe manages everyone (roles, state, password, especialidad, Google, permissions);
 * an Encargado manages encargados, auxiliares and invitados (Invitado -> Auxiliar,
 * Auxiliar <-> Encargado, reject an invitado, create auxiliares); an Auxiliar reads the team
 * list with name, role and turno only (no contact data reaches it); usuarios `ver` reads
 * everything. These are the Soporte users (one account for both
 * systems) and the role shown and assigned is the Soporte role; the habitual shift belongs to
 * this system only. Imported team perfiles without account are listed read-only.
 */
@Component({
  selector: 'app-usuarios',
  imports: [ResaltarDirective, BotonGuardarDirective, FormsModule, ModalComponent, IconoComponent, BarraFiltrosComponent, AccionesFilaComponent, PageHeaderComponent, PermisosUsuarioComponent],
  template: `
    <app-page-header titulo="Usuarios" [accion]="rolesCreables().length ? 'Nuevo usuario' : ''" (accionar)="nuevo()"
                     [descripcion]="descripcion()" />

    @if (invitados().length) {
      <div class="tarjeta mb-3 flex flex-wrap items-center gap-2 border-l-4 border-l-amber-400 bg-amber-50/60 p-3 text-sm text-amber-900">
        <app-icono nombre="hora" [tamano]="16" />
        <b>{{ invitados().length }}</b> cuenta(s) sin acceso (Invitado). Para darles acceso, elige su rol en la columna <b>Rol</b>; si no corresponde, recházala.
        <button class="btn-secundario btn-sm ml-auto" (click)="soloInvitados.set(!soloInvitados())">{{ soloInvitados() ? 'Ver todos' : 'Ver solo esas' }}</button>
      </div>
    }

    <app-barra-filtros etiqueta="Filtros de usuarios" [placeholder]="soloEquipo() ? 'Buscar por nombre' : 'Buscar por nombre o correo'" [(busqueda)]="busqueda"
                       [interruptores]="interruptores()" (alternar)="soloInvitados.set(!soloInvitados())"
                       (limpiar)="busqueda.set(''); soloInvitados.set(false)" />

    <div class="superficie-lista overflow-x-auto">
      <table class="tabla tabla-lista tabla-apilada">
        <thead><tr>
          <th scope="col">Nombre</th>
          @if (!soloEquipo()) { <th scope="col">Correo</th> }
          <th scope="col">Rol</th><th scope="col">Turno</th>
          @if (!soloEquipo()) { <th scope="col">Estado</th><th scope="col"><span class="sr-only">Acciones</span></th> }
        </tr></thead>
        <tbody>
          @for (u of filtrados(); track u.id) {
            <tr [class.bg-atencion-fondo]="u.role === 'Invitado'" appResaltar="usuarios" [resaltarId]="u.id">
              <td class="font-medium">
                {{ u.nombre_completo }} @if (u.id === auth.perfil()?.id) { <span class="chip bg-acento-suave text-acento-texto">tú</span> }
                @if (muestraSinCuenta(u, alcance())) { <span class="chip bg-superficie-3 text-texto-2" title="Perfil importado: su cuenta se crea la primera vez que entra con Google">sin cuenta (entra con Google)</span> }
                @if (u.especialidad) { <span class="block text-xs font-normal text-texto-3">{{ u.especialidad }}</span> }
              </td>
              @if (!soloEquipo()) {
              <td data-etiqueta="Correo">
                <span class="break-all">{{ u.correo }}</span>
                @if (u.google_email) {
                  <span class="chip mt-1 flex w-fit max-w-full items-center gap-1 bg-acento-suave text-acento-texto" [title]="'Cuenta de Google vinculada: ' + u.google_email">
                    <span aria-hidden="true" class="font-bold">G</span><span class="truncate">{{ u.google_email }}</span>
                  </span>
                }
              </td>
              }
              <td data-etiqueta="Rol">
                <select class="campo !py-1 md:!w-44" [attr.aria-label]="'Rol de ' + u.nombre_completo" [ngModel]="u.role" (ngModelChange)="actualizar(u, { role: $event })" [disabled]="!u.roles_permitidos.length">
                  @for (r of opcionesRol(u); track r.valor) { <option [value]="r.valor">{{ r.texto }}</option> }
                </select>
              </td>
              <td data-etiqueta="Turno">
                <select class="campo !py-1 md:!w-28" [attr.aria-label]="'Turno de ' + u.nombre_completo" [ngModel]="u.turno_habitual ?? ''" (ngModelChange)="actualizar(u, { turno_habitual: $event || null })" [disabled]="!u.editable || u.role !== 'Auxiliar'">
                  @for (t of turnos; track t.valor) { <option [value]="t.valor">{{ t.texto }}</option> }
                </select>
              </td>
              @if (!soloEquipo()) {
              <td data-etiqueta="Estado">
                <button class="chip toque cursor-pointer" [attr.aria-pressed]="u.activo" [class]="u.activo ? 'bg-ok-fondo text-ok-texto' : 'bg-superficie-3 text-texto-2'"
                        (click)="actualizar(u, { activo: !u.activo })" [disabled]="!puedeAlternarActivo(u)">
                  {{ u.activo ? 'Activo' : 'Inactivo' }}
                </button>
              </td>
              <td class="celda-acciones">
                <app-acciones-fila [acciones]="acciones(u)" [nombre]="u.nombre_completo" (elegir)="elegir(u, $event)" />
              </td>
              }
            </tr>
          } @empty {
            <tr><td [attr.colspan]="soloEquipo() ? 3 : 6" class="py-6 text-center text-sm text-texto-3">Ningún usuario coincide con la búsqueda.</td></tr>
          }
        </tbody>
      </table>
    </div>

    @if (permisosDe(); as u) {
      <app-permisos-usuario [usuario]="u" [soloLectura]="alcance()?.alcance !== 'admin'" [propio]="u.id === auth.perfil()?.id" (cerrar)="permisosDe.set(null)" />
    }

    <app-modal [abierto]="!!form()" titulo="Nuevo usuario" (cerrar)="form.set(null)">
      @if (form(); as f) {
        <div class="grid gap-3">
          <div><label for="usr-nombre" class="etiqueta">Nombre completo *</label><input id="usr-nombre" class="campo" [(ngModel)]="f.nombre" maxlength="120"></div>
          <div><label for="usr-correo" class="etiqueta">Correo *</label><input id="usr-correo" class="campo" type="email" [(ngModel)]="f.correo" maxlength="120"></div>
          <div><label for="usr-contrasena" class="etiqueta">Contraseña * (mínimo 8)</label><input id="usr-contrasena" class="campo" type="text" [(ngModel)]="f.password" maxlength="72"></div>
          <div>
            <label for="usr-rol" class="etiqueta">Rol</label>
            <select id="usr-rol" class="campo" [(ngModel)]="f.role">
              @for (r of rolesCreables(); track r.valor) { <option [value]="r.valor">{{ r.texto }}</option> }
            </select>
          </div>
        </div>
      }
      <ng-container pie>
        <button class="btn-secundario" (click)="form.set(null)">Cancelar</button>
        <button class="btn-primario" (click)="crear()" [disabled]="guardando()" [appBotonGuardar]="guardando()" [guardado]="guardado()" textoGuardado="Creado">Crear usuario</button>
      </ng-container>
    </app-modal>
  `,
})
export class UsuariosComponent implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly servicio = inject(UsuariosService);
  private readonly notificaciones = inject(NotificacionesService);

  /** What the session may do here (from the API); null until loaded = read-only */
  protected readonly alcance = signal<AlcanceUsuarios | null>(null);
  protected readonly muestraSinCuenta = muestraSinCuenta;
  protected readonly rolesCreables = computed(() => {
    const alcance = this.alcance();
    return alcance ? rolesNuevos(alcance) : [];
  });
  protected readonly descripcion = computed(() => DESCRIPCION[this.alcance()?.alcance ?? 'equipo']);
  /** Auxiliar: name, role and turno only */
  protected readonly soloEquipo = computed(() => soloEquipo(this.alcance()));
  protected readonly opcionesRol = opcionesRol;
  protected readonly puedeAlternarActivo = puedeAlternarActivo;
  private readonly confirmacion = inject(ConfirmacionService);
  /** User whose permission matrix is open */
  protected readonly permisosDe = signal<Pick<UsuarioSistema, 'id' | 'usuario_id' | 'nombre_completo' | 'role'> | null>(null);

  protected readonly usuarios = signal<UsuarioEquipo[]>([]);
  protected readonly form = signal<FormUsuario | null>(null);
  private readonly resaltado = inject(ResaltadoService);
  protected readonly guardando = signal(false);
  /** The primary button shows "✓ Guardado" for a moment after a save (confirmarGuardado) */
  protected readonly guardado = signal(false);

  protected readonly busqueda = signal('');
  protected readonly soloInvitados = signal(false);
  /** Accounts without access (Soporte Invitado) */
  protected readonly invitados = computed(() => this.usuarios().filter((u) => u.role === 'Invitado'));
  /** "Sin acceso" only while there are Invitado accounts (or the filter is still on) */
  protected readonly interruptores = computed<InterruptorBarra[]>(() =>
    this.invitados().length || this.soloInvitados()
      ? [{ clave: 'invitados', etiqueta: 'Sin acceso', activo: this.soloInvitados(), chip: 'Solo sin acceso' }]
      : []);
  /** Invitados primero; filtro por nombre o correo (sin importar tildes) */
  protected readonly filtrados = computed(() => {
    const texto = normalizar(this.busqueda().trim());
    return this.usuarios()
      .filter((u) => !this.soloInvitados() || u.role === 'Invitado')
      .filter((u) => !texto || normalizar(`${u.nombre_completo} ${u.correo ?? ''}`).includes(texto))
      .sort((a, b) => Number(b.role === 'Invitado') - Number(a.role === 'Invitado'));
  });

  protected readonly turnos = [
    { valor: '', texto: '—' }, { valor: 'M', texto: 'Mañana' }, { valor: 'MD', texto: 'Mediodía' },
    { valor: 'T', texto: 'Tarde' }, { valor: 'N', texto: 'Noche' },
  ];

  ngOnInit(): void {
    void this.cargar();
  }

  private async cargar(): Promise<void> {
    try {
      const [alcance, usuarios] = await Promise.all([this.servicio.alcance(), this.servicio.listar()]);
      this.alcance.set(alcance);
      this.usuarios.set(usuarios);
    } catch (e) {
      this.notificaciones.error(e);
    }
  }

  protected nuevo(): void {
    const roles = this.rolesCreables();
    if (!roles.length) return;
    this.form.set({ nombre: '', correo: '', password: '', role: roles.some((r) => r.valor === 'Auxiliar') ? 'Auxiliar' : roles[0].valor });
  }

  /** Crea el usuario en Soporte (puede entrar a ambos sistemas) */
  protected async crear(): Promise<void> {
    const f = this.form();
    if (!f) return;
    if (!f.nombre.trim() || !f.correo.trim() || f.password.length < 8) {
      this.notificaciones.aviso('Completa nombre, correo y una contraseña de al menos 8 caracteres.');
      return;
    }
    this.guardando.set(true);
    try {
      const creado = await this.servicio.crear({ nombre_completo: f.nombre.trim(), correo: f.correo.trim(), password: f.password, role: f.role });
      this.notificaciones.exito('Usuario creado. Ya puede iniciar sesión.');
      await confirmarGuardado(this.guardado);
      this.form.set(null);
      await this.cargar();
      this.resaltado.marcar('usuarios', creado.id);
    } catch (e) {
      this.notificaciones.error(e, 'No se creó');
    } finally {
      this.guardando.set(false);
    }
  }

  /** Changes role, state or shift (role and state are the Soporte ones) */
  protected async actualizar(u: UsuarioEquipo, cambios: CambiosUsuario): Promise<void> {
    try {
      await this.servicio.actualizar(u.id, cambios);
      this.notificaciones.exito('Usuario actualizado.');
    } catch (e) {
      this.notificaciones.error(e);
      // Redraw the table so the select goes back to the saved value (not the one that failed)
      this.usuarios.set([]);
    }
    await this.cargar();
  }

  /** Row menu, from the flags the API returned for this session */
  protected acciones(u: UsuarioEquipo) {
    const alcance = this.alcance();
    return alcance ? accionesDe(u, alcance) : [];
  }

  protected elegir(u: UsuarioEquipo, clave: string): void {
    if (clave === 'permisos' && u.usuario_id !== null) this.permisosDe.set({ ...u, usuario_id: u.usuario_id });
    else if (clave === 'especialidad') void this.cambiarEspecialidad(u);
    else if (clave === 'password') void this.cambiarPassword(u);
    else if (clave === 'rechazar') void this.rechazar(u);
    else if (clave === 'google') void this.desvincularGoogle(u);
  }

  /** Rejecting an invitado deactivates the account (only the Jefe can enable it again) */
  protected async rechazar(u: UsuarioEquipo): Promise<void> {
    const confirmado = await this.confirmacion.pedir({
      titulo: '¿Rechazar esta cuenta?',
      mensaje: `${u.nombre_completo} (${u.correo ?? 'sin correo'}) no tendrá acceso.`,
      consecuencias: ['La cuenta queda inactiva; solo la Jefatura puede volver a activarla.'],
      aceptar: 'Rechazar',
      peligro: true,
    });
    if (!confirmado) return;
    await this.actualizar(u, { activo: false });
  }

  protected async desvincularGoogle(u: UsuarioEquipo): Promise<void> {
    if (!u.google_email) return;
    const confirmado = await this.confirmacion.pedir({
      titulo: '¿Desvincular su cuenta de Google?',
      mensaje: `${u.nombre_completo} ya no podrá entrar con ${u.google_email} (salvo que sea el correo de su usuario).`,
      aceptar: 'Desvincular',
      peligro: false,
    });
    if (!confirmado) return;
    try {
      await this.servicio.desvincularGoogle(u.id);
      this.notificaciones.exito('Cuenta de Google desvinculada.');
    } catch (e) {
      this.notificaciones.error(e, 'No se desvinculó');
    }
    await this.cargar();
  }

  /** Sets the especialidad shown in the team list (empty clears it) */
  protected async cambiarEspecialidad(u: UsuarioEquipo): Promise<void> {
    if (u.usuario_id === null) return;
    const valor = prompt(`Especialidad de ${u.nombre_completo} (vacío para quitarla):`, u.especialidad ?? '');
    if (valor === null) return;
    try {
      await this.servicio.guardarEspecialidad(u.usuario_id, valor.trim().slice(0, 120) || null);
      this.notificaciones.exito('Especialidad guardada.');
    } catch (e) {
      this.notificaciones.error(e, 'No se guardó la especialidad');
    }
    await this.cargar();
  }

  protected async cambiarPassword(u: UsuarioEquipo): Promise<void> {
    const nueva = prompt(`Nueva contraseña para ${u.correo ?? u.nombre_completo} (mínimo 8 caracteres):`);
    if (!nueva) return;
    try {
      await this.servicio.cambiarPassword(u.id, nueva);
      this.notificaciones.exito('Contraseña cambiada.');
    } catch (e) {
      this.notificaciones.error(e);
    }
  }
}
