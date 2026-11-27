import { Component, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IconoComponent } from '../../compartido/icono.component';
import { ModalComponent } from '../../compartido/modal.component';
import { AnuncioEquipoService } from '../../core/anuncio-equipo.service';
import { NotificacionesService } from '../../core/notificaciones.service';

/** Max length of the announcement (Django `maxlength="300"`) */
const MAXIMO_ANUNCIO = 300;

/**
 * Megaphone in the Jefe's top bar: opens "Publicar anuncio" from any page. Shows the current
 * announcement (to replace or take down) and publishes the new one to the whole team, who get
 * it as the strip under their top bar.
 */
@Component({
  selector: 'app-publicar-anuncio',
  imports: [FormsModule, IconoComponent, ModalComponent],
  host: { class: 'block' },
  template: `
    @if (variante() === 'icono') {
      <button type="button" class="btn-fantasma relative min-h-11 min-w-11 justify-center" (click)="abrir()"
              title="Publicar anuncio" aria-label="Publicar anuncio para el equipo" aria-haspopup="dialog">
        <app-icono nombre="megafono" [tamano]="20" />
        @if (servicio.anuncio()?.message) {
          <span class="absolute top-2.5 right-2.5 h-2 w-2 rounded-full bg-atencion-punto ring-2 ring-fondo" aria-hidden="true"></span>
        }
      </button>
    } @else {
      <button type="button" class="btn-secundario min-h-11 w-full" (click)="abrir()" aria-haspopup="dialog">
        <app-icono nombre="megafono" [tamano]="16" /> {{ servicio.anuncio()?.message ? 'Anuncio publicado · cambiar' : 'Publicar anuncio' }}
      </button>
    }

    <app-modal [abierto]="abierto()" titulo="Publicar anuncio para el equipo" [cerrarConFondo]="true" (cerrar)="abierto.set(false)">
      @if (servicio.anuncio()?.message) {
        <div class="mb-4 rounded-control bg-superficie-2 px-3 py-2.5 text-sm">
          <p class="m-0 mb-1 text-xs font-medium text-texto-3">Anuncio actual · {{ servicio.anuncio()!.author }} · {{ servicio.anuncio()!.at }}</p>
          <p class="m-0 whitespace-pre-line text-texto">{{ servicio.anuncio()!.message }}</p>
          <button type="button" class="btn-fantasma btn-sm mt-2 -ml-2 text-critico-texto" [disabled]="guardando()" (click)="quitar()">Quitar anuncio</button>
        </div>
      }
      <form id="form-anuncio" (ngSubmit)="publicar()">
        <label class="etiqueta" for="texto-anuncio">{{ servicio.anuncio()?.message ? 'Nuevo anuncio (reemplaza al actual)' : 'Anuncio' }}</label>
        <textarea id="texto-anuncio" class="campo min-h-24" rows="3" name="texto" [maxlength]="maximo" required
                  placeholder="Un aviso para el equipo: corte de red, algo que llegó, un recordatorio…"
                  [ngModel]="texto()" (ngModelChange)="texto.set($event)"></textarea>
        <p class="mt-1 text-xs text-texto-3">Le aparece a todo el equipo arriba de la pantalla hasta que tocan "Entendido". {{ texto().length }}/{{ maximo }}</p>
        @if (error()) { <p class="mt-2 text-sm text-critico-texto" role="alert">{{ error() }}</p> }
        <div class="mt-4 flex justify-end gap-2">
          <button type="button" class="btn-secundario min-h-11" (click)="abierto.set(false)">Cancelar</button>
          <button type="submit" class="btn-primario min-h-11" [disabled]="guardando() || !texto().trim()">Publicar</button>
        </div>
      </form>
    </app-modal>
  `,
})
export class PublicarAnuncioComponent {
  /** Icon in the desktop top bar, or a full-width button (the Jefe's home on phones, where the bar is full) */
  readonly variante = input<'icono' | 'boton'>('icono');

  protected readonly servicio = inject(AnuncioEquipoService);
  private readonly notificaciones = inject(NotificacionesService);

  protected readonly maximo = MAXIMO_ANUNCIO;
  protected readonly abierto = signal(false);
  protected readonly texto = signal('');
  protected readonly guardando = signal(false);
  protected readonly error = signal('');

  protected abrir(): void {
    this.texto.set('');
    this.error.set('');
    this.abierto.set(true);
  }

  protected async publicar(): Promise<void> {
    const mensaje = this.texto().trim();
    if (!mensaje) return;
    if (await this.guardar(mensaje)) this.notificaciones.exito('Anuncio publicado');
  }

  protected async quitar(): Promise<void> {
    if (await this.guardar('')) this.notificaciones.exito('Anuncio quitado');
  }

  private async guardar(mensaje: string): Promise<boolean> {
    this.guardando.set(true);
    this.error.set('');
    try {
      await this.servicio.publicar(mensaje);
      this.abierto.set(false);
      return true;
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'No se pudo publicar. Revisa la conexión y reintenta.');
      return false;
    } finally {
      this.guardando.set(false);
    }
  }
}
