/**
 * Portfolio demo (docs/DEMO.md): the one-click sign-in roles and the demo build settings.
 * The backend decides whether demo mode is on (`GET /api/auth/config` → `demo: true`); the
 * build only says whether to wait patiently for a cold-starting free backend.
 */
import { HttpClient } from '@angular/common/http';
import { inject, InjectionToken } from '@angular/core';
import { environment } from '../../environments/environment';

/** Roles of `POST /api/auth/demo`, in the order the login shows them */
export const ROLES_DEMO = [
  { rol: 'jefe', texto: 'jefe' },
  { rol: 'tecnico', texto: 'técnico' },
  { rol: 'encargado', texto: 'encargado' },
  { rol: 'auxiliar', texto: 'auxiliar' },
] as const;

export type RolDemo = (typeof ROLES_DEMO)[number]['rol'];

export interface DemoBuild {
  /** Demo build (`--configuration production,demo`): wait for and retry the login config */
  activo: boolean;
  /** Pending config time before the login says "Despertando la demo…" */
  esperaMs: number;
  /** Extra config attempts after a failure (with `pausaMs`, at least ~2 min of polling) */
  reintentos: number;
  /** Pause between attempts */
  pausaMs: number;
  /** Estimated cold start shown as a countdown while the demo wakes up */
  cuentaRegresivaS: number;
}

export const DEMO_BUILD = new InjectionToken<DemoBuild>('DEMO_BUILD', {
  providedIn: 'root',
  factory: () => ({ activo: environment.demo === true, esperaMs: 2500, reintentos: 40, pausaMs: 3000, cuentaRegresivaS: 60 }),
});

/**
 * Demo build only: one fire-and-forget request at startup, on any page, so the free backend
 * starts booting while the visitor reads. `GET /api/auth/config` is public, cheap and goes through
 * the same Vercel `/api/*` rewrite as the app (Render's `/health` is not under `/api`). It never
 * blocks bootstrap and a failure stays silent: the login keeps polling on its own.
 */
export function despertarBackendDemo(): void {
  if (!inject(DEMO_BUILD).activo) return;
  inject(HttpClient)
    .get(`${environment.apiUrl}/auth/config`)
    .subscribe({ error: () => undefined });
}
