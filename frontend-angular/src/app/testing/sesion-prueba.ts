import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../core/auth.service';
import type { Perfil, RolSoporte } from '../core/modelos';
import type { MapaPermisos } from '../core/permisos';

/**
 * Test-only: configures TestBed with the real AuthService (no stored token, so
 * `inicializar()` makes no request) and a signed-in perfil with `role`, `permisos`
 * and the modules granted by a per-user exception (`excepciones`).
 * Resets TestBed first, so one test may build several sessions.
 */
export function sesionPrueba(role: RolSoporte, permisos: MapaPermisos, excepciones: string[] = []): AuthService {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
  });
  const auth = TestBed.inject(AuthService);
  auth.perfil.set({ id: 'p1', nombre_completo: 'Prueba', correo: 'prueba@upds.local', activo: true, role, permisos, excepciones } as Perfil);
  return auth;
}
