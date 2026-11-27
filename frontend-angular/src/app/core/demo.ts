/**
 * Portfolio demo (docs/DEMO.md): the one-click sign-in roles and the demo build settings.
 * The backend decides whether demo mode is on (`GET /api/auth/config` → `demo: true`); the
 * build only says whether to wait patiently for a cold-starting free backend.
 */
import { InjectionToken } from '@angular/core';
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
  /** Extra config attempts after a failure (a free backend may take ~1 min to start) */
  reintentos: number;
  /** Pause between attempts */
  pausaMs: number;
}

export const DEMO_BUILD = new InjectionToken<DemoBuild>('DEMO_BUILD', {
  providedIn: 'root',
  factory: () => ({ activo: environment.demo === true, esperaMs: 2500, reintentos: 8, pausaMs: 5000 }),
});
