import { Component, computed, DestroyRef, effect, inject, OnInit, signal, untracked } from '@angular/core';
import { PageHeaderComponent } from '../../compartido/page-header.component';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/auth.service';
import { horaActual, saludoDelDia } from '../../core/fechas';
import { InicioSoporteService, PresenciaEquipo } from '../../core/inicio-soporte.service';
import { EquipoPresenciaComponent } from './equipo-presencia.component';
import { EstadoOperacionesService } from '../layout/estado-operaciones.service';

/** Team refresh period (Django `inicio.js`: every 20 s) */
const REFRESCO_MS = 20_000;

/**
 * Soporte home (Django `inicio`), for Técnico and Decano: the team right now. Registering is
 * the top bar button, my state the pill beside it, and the team announcement the strip under it.
 */
@Component({
  selector: 'app-inicio-soporte',
  imports: [PageHeaderComponent, EquipoPresenciaComponent],
  template: `
    <!-- My state lives in the top bar pill (next to the avisos bell), on every page -->
    <app-page-header [titulo]="saludo()" descripcion="Así está tu equipo ahora" />

    @if (error()) {
      <div class="tarjeta mb-4 border-critico-punto/40 bg-critico-fondo p-4 text-sm text-critico-texto">
        No se pudo cargar el inicio: {{ error() }}
        <button class="btn-secundario btn-sm ml-2" (click)="cargar()">Reintentar</button>
      </div>
    }

    <!-- The team announcement shows as the strip under the top bar, on every page -->
    <section class="tarjeta p-4">
      <header class="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h2 class="font-semibold">El equipo ahora</h2>
        <small class="text-xs text-texto-3">actualiza cada 20 s</small>
      </header>
      @if (cargando() && !equipo()) {
        <p class="text-sm text-texto-3">Cargando…</p>
      } @else {
        <app-equipo-presencia [presencia]="equipo()" />
      }
    </section>
  `,
})
export class InicioSoporteComponent implements OnInit {
  private readonly inicio = inject(InicioSoporteService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly equipo = signal<PresenciaEquipo | null>(null);
  protected readonly cargando = signal(true);
  protected readonly error = signal('');

  /** The top bar pill (layout); absent when the page is rendered on its own */
  private readonly estadoOperaciones = inject(EstadoOperacionesService, { optional: true });

  private readonly auth = inject(AuthService);
  /** "Buenas tardes, Ana" like the Jefe's home; the hour follows the top bar clock (per minute) */
  protected readonly saludo = computed(() => {
    const nombre = (this.auth.perfil()?.nombre_completo ?? '').trim().split(/\s+/)[0];
    const saludo = saludoDelDia(this.estadoOperaciones?.hora() ?? horaActual(environment.zonaHoraria));
    return nombre ? `${saludo}, ${nombre}` : saludo;
  });

  /** Deduplicated: the pill re-reads my presence every minute, mostly unchanged */
  private readonly miEstado = computed(() => this.estadoOperaciones?.yo()?.estado_actual ?? null);

  constructor() {
    // A change from the pill shows up in "El equipo ahora" right away, not at the next 20 s tick
    let anterior: string | null = null;
    effect(() => {
      const actual = this.miEstado();
      if (anterior !== null && actual !== anterior) untracked(() => void this.refrescar());
      anterior = actual;
    });
  }

  ngOnInit(): void {
    void this.cargar();
    const intervalo = setInterval(() => void this.refrescar(), REFRESCO_MS);
    this.destroyRef.onDestroy(() => clearInterval(intervalo));
  }

  protected async cargar(): Promise<void> {
    this.cargando.set(true);
    this.error.set('');
    try {
      this.equipo.set(await this.inicio.equipo());
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : String(e));
    } finally {
      this.cargando.set(false);
    }
  }

  /** Silent periodic refresh of the team (errors keep the last data, like Django) */
  private async refrescar(): Promise<void> {
    try {
      this.equipo.set(await this.inicio.equipo());
    } catch {
      // Keep the last good list
    }
  }

}
