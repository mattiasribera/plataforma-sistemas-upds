import { Injectable, signal } from '@angular/core';
import { ErrorSistema } from './errores';

/** Tipo visual de la notificación */
export type TipoNotificacion = 'exito' | 'error' | 'aviso' | 'info';

/** Button inside a toast (e.g. "Actualizar") */
export interface AccionNotificacion {
  texto: string;
  ejecutar: () => void;
}

export interface Notificacion {
  id: number;
  tipo: TipoNotificacion;
  mensaje: string;
  detalle?: string | null;
  accion?: AccionNotificacion;
}

/**
 * Notificaciones flotantes (toasts) para avisar éxitos y errores.
 */
@Injectable({ providedIn: 'root' })
export class NotificacionesService {
  /** Notificaciones visibles */
  readonly lista = signal<Notificacion[]>([]);
  private contador = 0;

  /**
   * Muestra una notificación. Success/info/warning close by themselves; an error stays
   * until the user closes it, so there is time to read it (WCAG 2.2.1).
   */
  mostrar(tipo: TipoNotificacion, mensaje: string, detalle?: string | null, duracionMs = 5000): void {
    const id = ++this.contador;
    this.lista.update((actual) => [...actual, { id, tipo, mensaje, detalle }]);
    if (tipo !== 'error') setTimeout(() => this.cerrar(id), duracionMs);
  }

  /** Toast with an action button; it stays until the action runs or the user closes it */
  conAccion(tipo: TipoNotificacion, mensaje: string, accion: AccionNotificacion): void {
    const id = ++this.contador;
    this.lista.update((actual) => [...actual, { id, tipo, mensaje, accion }]);
  }

  exito(mensaje: string): void { this.mostrar('exito', mensaje); }
  aviso(mensaje: string): void { this.mostrar('aviso', mensaje); }

  /** Muestra un error de cualquier tipo con su sugerencia si existe */
  error(error: unknown, prefijo = ''): void {
    const mensaje = error instanceof Error ? error.message : String(error);
    const sugerencia = error instanceof ErrorSistema ? error.sugerencia : null;
    this.mostrar('error', prefijo ? `${prefijo}: ${mensaje}` : mensaje, sugerencia);
    console.error(error);
  }

  /** Cierra una notificación */
  cerrar(id: number): void {
    this.lista.update((actual) => actual.filter((n) => n.id !== id));
  }
}
