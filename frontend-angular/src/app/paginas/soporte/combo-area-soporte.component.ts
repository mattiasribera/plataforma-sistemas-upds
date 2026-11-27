import { Component, computed, effect, ElementRef, input, model, signal, untracked, viewChild } from '@angular/core';
import { normalizar } from '../../compartido/buscador.component';
import { IconoComponent } from '../../compartido/icono.component';
import { DestinoSoporte } from './selector-area-soporte.component';

/** Last step of the path: "Cajas" for "Administración › Finanzas › Cajas" */
export function nombreDestino(d: Pick<DestinoSoporte, 'ruta'>): string {
  return d.ruta.split(' › ').at(-1) ?? d.ruta;
}

/** Path without its last step, to tell apart places with the same name */
function contextoDestino(d: Pick<DestinoSoporte, 'ruta'>): string {
  return d.ruta.split(' › ').slice(0, -1).join(' › ');
}

/** A place as the combobox lists it: by its own name, alphabetically */
interface OpcionArea {
  destino: DestinoSoporte;
  nombre: string;
  /** Path shown only when another place has the same name */
  contexto: string;
}

/** Alphabetical by name (Spanish rules, accents ignored), then by path */
export function opcionesArea(destinos: readonly DestinoSoporte[]): OpcionArea[] {
  const cuenta = new Map<string, number>();
  for (const d of destinos) cuenta.set(nombreDestino(d), (cuenta.get(nombreDestino(d)) ?? 0) + 1);
  return destinos
    .map((destino) => {
      const nombre = nombreDestino(destino);
      return { destino, nombre, contexto: (cuenta.get(nombre) ?? 0) > 1 ? contextoDestino(destino) : '' };
    })
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }) || a.contexto.localeCompare(b.contexto, 'es'));
}

/**
 * Combobox de área de Nueva atención (presentacional): un solo campo que muestra el nombre
 * del área elegida ("Cajas") y, al enfocarlo o escribir, despliega la lista alfabética
 * filtrada (la búsqueda también encuentra por sector o dependencia). Teclado: flechas,
 * Enter elige, Escape cierra.
 */
@Component({
  selector: 'app-combo-area-soporte',
  imports: [IconoComponent],
  host: { class: 'block' },
  template: `
    @if (conEtiqueta()) { <label class="etiqueta" [for]="idCampo()">Área</label> }
    <div class="relative">
      <input #campo class="campo pr-9" [id]="idCampo()" type="text" autocomplete="off" role="combobox" aria-autocomplete="list"
             [attr.aria-expanded]="abierto()" [attr.aria-controls]="idCampo() + '-lista'"
             [attr.aria-activedescendant]="abierto() && filtradas()[activa()] ? idCampo() + '-op-' + activa() : null"
             [placeholder]="placeholder()" [value]="texto()"
             (focus)="abrir()" (click)="abrir()" (input)="escribir($any($event.target).value)" (keydown)="teclear($event)" (blur)="cerrar()">
      <span class="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-texto-3 transition" [class.rotate-180]="abierto()">
        <app-icono nombre="abajo" [tamano]="16" />
      </span>
      @if (abierto()) {
        <ul #lista class="entra-flotante absolute inset-x-0 top-full z-20 mt-1 max-h-64 overflow-y-auto rounded-control border border-borde bg-superficie py-1 text-sm shadow-sombra-2"
            role="listbox" [id]="idCampo() + '-lista'" aria-label="Áreas y dependencias">
          @for (o of filtradas(); track o.destino.clave; let i = $index) {
            <li role="option" class="toque flex cursor-pointer items-center gap-2 px-3 py-2"
                [id]="idCampo() + '-op-' + i" [attr.aria-selected]="seleccion()?.clave === o.destino.clave"
                [class]="i === activa() ? 'bg-superficie-3' : ''"
                (mousedown)="$event.preventDefault()" (mouseenter)="activa.set(i)" (click)="elegir(o)">
              <span class="min-w-0 flex-1 truncate">
                <span [class]="seleccion()?.clave === o.destino.clave ? 'font-semibold text-acento-texto' : 'text-texto'">{{ o.nombre }}</span>
                @if (o.contexto) { <span class="text-xs text-texto-3"> · {{ o.contexto }}</span> }
              </span>
              @if (seleccion()?.clave === o.destino.clave) { <app-icono class="text-acento-texto" nombre="check" [tamano]="16" /> }
            </li>
          } @empty {
            <li class="px-3 py-2 text-texto-3">Sin coincidencias.</li>
          }
        </ul>
      }
    </div>
  `,
})
export class ComboAreaSoporteComponent {
  readonly destinos = input<DestinoSoporte[]>([]);
  readonly seleccion = model<DestinoSoporte | null>(null);
  readonly idCampo = input('combo-area');
  /** False when the page draws its own label (for = idCampo) */
  readonly conEtiqueta = input(true);
  readonly placeholder = input('Busca el área o la dependencia');

  private readonly lista = viewChild<ElementRef<HTMLElement>>('lista');

  protected readonly abierto = signal(false);
  /** Text being typed; null shows the chosen área's name */
  protected readonly filtro = signal<string | null>(null);
  /** Highlighted option (keyboard and hover) */
  protected readonly activa = signal(0);

  private readonly opciones = computed(() => opcionesArea(this.destinos()));
  protected readonly filtradas = computed(() => {
    const q = normalizar((this.filtro() ?? '').trim());
    return q ? this.opciones().filter((o) => normalizar(o.nombre).includes(q) || o.destino.busca.includes(q)) : this.opciones();
  });
  protected readonly texto = computed(() => {
    const s = this.seleccion();
    return this.filtro() ?? (s ? nombreDestino(s) : '');
  });

  constructor() {
    // Keep the highlighted option in view while moving with the keyboard
    effect(() => {
      const i = this.activa();
      const ul = this.lista()?.nativeElement;
      untracked(() => ul?.children[i]?.scrollIntoView({ block: 'nearest' }));
    });
  }

  protected abrir(): void {
    if (this.abierto()) return;
    const i = this.filtradas().findIndex((o) => o.destino.clave === this.seleccion()?.clave);
    this.activa.set(Math.max(0, i));
    this.abierto.set(true);
  }

  protected escribir(valor: string): void {
    this.filtro.set(valor);
    this.activa.set(0);
    this.abierto.set(true);
    if (!valor.trim()) this.seleccion.set(null);
  }

  protected elegir(o: OpcionArea): void {
    this.seleccion.set(o.destino);
    this.filtro.set(null);
    this.abierto.set(false);
  }

  /** Leaving the field drops half-typed text: it shows the chosen área again */
  protected cerrar(): void {
    this.abierto.set(false);
    this.filtro.set(null);
  }

  protected teclear(e: KeyboardEvent): void {
    const n = this.filtradas().length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!this.abierto()) return this.abrir();
      if (n) this.activa.set((this.activa() + (e.key === 'ArrowDown' ? 1 : n - 1)) % n);
    } else if (e.key === 'Enter' && this.abierto()) {
      // Choosing an option must not submit the form
      e.preventDefault();
      const o = this.filtradas()[this.activa()];
      if (o) this.elegir(o);
    } else if (e.key === 'Escape' && this.abierto()) {
      e.preventDefault();
      this.cerrar();
    }
  }
}
