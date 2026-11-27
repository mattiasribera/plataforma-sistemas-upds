import { Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconoComponent } from './icono.component';

/** One breadcrumb step; the last one (the current page) usually has no route */
export interface Miga {
  etiqueta: string;
  ruta?: string;
}

/**
 * Page header (presentational, DESIGN.md §9.1): breadcrumb or subtitle above the
 * one `h1` of the page, an optional description below, secondary actions
 * projected with `[acciones]` and ONE primary action rendered here so it always
 * has the same size and an icon. Actions are hidden when printing.
 *
 * ```html
 * <app-page-header titulo="Atenciones de soporte" [descripcion]="total + ' registros'"
 *                  accion="Nueva atención" accionRuta="/soporte/atenciones/nueva">
 *   <button acciones class="btn-secundario min-h-11">Exportar</button>
 * </app-page-header>
 * ```
 */
@Component({
  selector: 'app-page-header',
  imports: [RouterLink, IconoComponent],
  host: { class: 'mb-4 block' },
  template: `
    <header class="flex flex-wrap items-end justify-between gap-3">
      <div class="min-w-0">
        @if (migas().length) {
          <nav aria-label="Ruta de navegación" class="mb-0.5 text-sm text-texto-2">
            <ol class="flex flex-wrap items-center gap-1">
              @for (m of migas(); track $index; let ultima = $last) {
                <li class="flex items-center gap-1">
                  @if (m.ruta && !ultima) {
                    <a class="toque inline-flex items-center rounded hover:text-acento-texto hover:underline" [routerLink]="m.ruta">{{ m.etiqueta }}</a>
                  } @else {
                    <span [attr.aria-current]="ultima ? 'page' : null">{{ m.etiqueta }}</span>
                  }
                  @if (!ultima) { <span aria-hidden="true">›</span> }
                </li>
              }
            </ol>
          </nav>
        } @else if (subtitulo()) {
          <p class="mb-0.5 text-sm font-medium text-texto-2">{{ subtitulo() }}</p>
        }
        <h1 class="text-2xl font-bold text-texto">{{ titulo() }}</h1>
        @if (descripcion()) {
          <p class="mt-0.5 text-sm text-texto-2">{{ descripcion() }}</p>
        }
      </div>
      <div class="no-imprimir flex w-full flex-wrap items-center gap-2 sm:w-auto">
        <ng-content select="[acciones]" />
        @if (accion()) {
          @if (accionRuta(); as ruta) {
            <a class="btn-primario min-h-11" [routerLink]="ruta">
              <app-icono [nombre]="accionIcono()" [tamano]="16" /> {{ accion() }}
            </a>
          } @else {
            <button type="button" class="btn-primario min-h-11" [disabled]="accionDeshabilitada()" (click)="accionar.emit()">
              <app-icono [nombre]="accionIcono()" [tamano]="16" /> {{ accion() }}
            </button>
          }
        }
      </div>
    </header>
  `,
})
export class PageHeaderComponent {
  /** The page `h1`; it should match the route title */
  readonly titulo = input.required<string>();
  /** Breadcrumb above the title (wins over `subtitulo`) */
  readonly migas = input<Miga[]>([]);
  /** Short line above the title when there is no breadcrumb */
  readonly subtitulo = input('');
  /** Line under the title: what the page is for, or a count ("2936 registros") */
  readonly descripcion = input('');
  /** Label of the primary action; no primary button when empty */
  readonly accion = input('');
  /** `ICONOS` key of the primary action */
  readonly accionIcono = input('agregar');
  /** When set, the primary action is a link to this route instead of a button */
  readonly accionRuta = input<string | null>(null);
  readonly accionDeshabilitada = input(false);
  /** Primary button clicked (not emitted for `accionRuta`) */
  readonly accionar = output<void>();
}
