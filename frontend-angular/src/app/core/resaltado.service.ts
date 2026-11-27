import { Injectable, signal } from '@angular/core';
import { MarcaResaltado, nuevaMarca } from './resaltado';

/**
 * Remembers the row a page just created or edited, so the list highlights it once
 * when it renders again (also across a navigation, e.g. a form page back to its list).
 */
@Injectable({ providedIn: 'root' })
export class ResaltadoService {
  private readonly _marca = signal<MarcaResaltado | null>(null);
  readonly marca = this._marca.asReadonly();

  marcar(lista: string, id: string | number | null | undefined): void {
    if (id === null || id === undefined) return;
    this._marca.set(nuevaMarca(lista, id, Date.now()));
  }

  /** The highlight ran: the mark is spent (a later reload must not flash the row again) */
  consumir(): void {
    this._marca.set(null);
  }
}
