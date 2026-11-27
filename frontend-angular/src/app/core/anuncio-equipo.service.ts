import { computed, inject, Injectable, signal } from '@angular/core';
import { AnuncioEquipo, InicioSoporteService } from './inicio-soporte.service';

/** The frontend uses no push channel (no `/ws`): the announcement is read again every 15 s, a
 *  tiny request (it lives in the API's memory), so a new one shows up without reloading */
const CADA_ANUNCIO_MS = 15_000;
/** Last announcement this browser dismissed ("Entendido") */
const CLAVE_VISTO = 'anuncio.visto';

/** Identity of an announcement: the API has no id, so author + time + text */
export function claveAnuncio(a: AnuncioEquipo | null): string | null {
  return a?.message ? `${a.author ?? ''}|${a.at ?? ''}|${a.message}` : null;
}

function leerVisto(): string | null {
  try {
    return localStorage.getItem(CLAVE_VISTO);
  } catch {
    return null;
  }
}

/**
 * The team announcement for the whole shell: polled while the tab is visible, shown as a
 * strip on every page until dismissed (remembered per browser), and published by the Jefe
 * from the top bar. Publishing replaces the current one; an empty message deletes it.
 */
@Injectable({ providedIn: 'root' })
export class AnuncioEquipoService {
  private readonly inicio = inject(InicioSoporteService);

  readonly anuncio = signal<AnuncioEquipo | null>(null);
  private readonly visto = signal<string | null>(leerVisto());
  /** There is an announcement this browser has not dismissed yet */
  readonly pendiente = computed(() => {
    const clave = claveAnuncio(this.anuncio());
    return clave !== null && clave !== this.visto();
  });

  private iniciado = false;

  /** Starts polling; idempotent. The interval lives as long as the app (root service) */
  iniciar(): void {
    if (this.iniciado) return;
    this.iniciado = true;
    void this.leer();
    setInterval(() => {
      if (!document.hidden) void this.leer();
    }, CADA_ANUNCIO_MS);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) void this.leer();
    });
    // Coming back to the window (another app was in front) reads it right away
    window.addEventListener('focus', () => void this.leer());
  }

  marcarVisto(): void {
    const clave = claveAnuncio(this.anuncio());
    if (!clave) return;
    this.visto.set(clave);
    try {
      localStorage.setItem(CLAVE_VISTO, clave);
    } catch {
      // Blocked storage: dismissed for this visit only
    }
  }

  /** Publishes (or deletes, with an empty message); the author does not get the strip for their own */
  async publicar(mensaje: string): Promise<void> {
    this.anuncio.set(await this.inicio.publicarAnuncio(mensaje));
    this.marcarVisto();
  }

  private async leer(): Promise<void> {
    try {
      this.anuncio.set(await this.inicio.anuncio());
    } catch {
      // Keep the last one: a failed read must not flash the strip away and back
    }
  }
}
