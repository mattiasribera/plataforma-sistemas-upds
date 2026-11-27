import { DestroyRef, Injectable, inject } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { SwUpdate } from '@angular/service-worker';
import { NotificacionesService } from './notificaciones.service';
import { debeBuscarVersion, esVersionLista } from './actualizacion';

/**
 * Tells the user when a new build is deployed so nobody stays on an old version:
 * the service worker downloads it in the background (VERSION_READY) and a toast
 * "Hay una nueva versión · Actualizar" reloads the page onto it. Long-lived tabs
 * check again when they become visible (at most every 15 min).
 * Does nothing where the service worker is off (dev builds, plain HTTP origins).
 */
@Injectable({ providedIn: 'root' })
export class ActualizacionService {
  private readonly sw = inject(SwUpdate);
  private readonly avisos = inject(NotificacionesService);
  private readonly documento = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private ultimaRevision: number | null = Date.now();
  private avisado = false;

  iniciar(): void {
    if (!this.sw.isEnabled) return;
    const sub = this.sw.versionUpdates.subscribe((evento) => {
      if (esVersionLista(evento)) this.avisar('Hay una nueva versión');
    });
    const unrec = this.sw.unrecoverable.subscribe(() => this.avisar('Esta versión ya no está disponible'));
    const alVolver = () => {
      const ahora = Date.now();
      if (!debeBuscarVersion(this.ultimaRevision, ahora, this.documento.visibilityState === 'visible')) return;
      this.ultimaRevision = ahora;
      this.sw.checkForUpdate().catch(() => undefined);
    };
    this.documento.addEventListener('visibilitychange', alVolver);
    this.destroyRef.onDestroy(() => {
      sub.unsubscribe();
      unrec.unsubscribe();
      this.documento.removeEventListener('visibilitychange', alVolver);
    });
  }

  /** One persistent toast per page life; "Actualizar" reloads onto the new version */
  private avisar(mensaje: string): void {
    if (this.avisado) return;
    this.avisado = true;
    this.avisos.conAccion('info', mensaje, {
      texto: 'Actualizar',
      ejecutar: () => this.documento.location.reload(),
    });
  }
}
