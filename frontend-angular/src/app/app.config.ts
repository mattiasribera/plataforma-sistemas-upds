import { ApplicationConfig, LOCALE_ID, inject, isDevMode, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { registerLocaleData } from '@angular/common';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import localeEs from '@angular/common/locales/es';
import localeEsBo from '@angular/common/locales/es-BO';
import { provideRouter, TitleStrategy, withComponentInputBinding, withViewTransitions } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { routes } from './app.routes';
import { ActualizacionService } from './core/actualizacion.service';
import { authInterceptor } from './core/auth.interceptor';
import { despertarBackendDemo } from './core/demo';
import { TituloAppStrategy } from './core/marca';
import { alCrearTransicionRuta } from './core/transiciones';

// Spanish (Bolivia) for Angular pipes; 'es' stays registered as the generic fallback.
// Dates shown to people go through the shared formatter (core/fechas.ts formatoFecha / FechaPipe).
registerLocaleData(localeEsBo, 'es-BO');
registerLocaleData(localeEs, 'es');

/** Configuración global de la aplicación */
export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // Route changes cross-fade the content area only (styles.css "Motion"); never on first load
    provideRouter(routes, withComponentInputBinding(), withViewTransitions({ skipInitialTransition: true, onViewTransitionCreated: alCrearTransicionRuta })),
    provideHttpClient(withInterceptors([authInterceptor])),
    { provide: LOCALE_ID, useValue: 'es-BO' },
    { provide: TitleStrategy, useClass: TituloAppStrategy },
    // PWA: shell-only cache (ngsw-config.json, never /api); production builds only, once the app settles
    provideServiceWorker('ngsw-worker.js', { enabled: !isDevMode(), registrationStrategy: 'registerWhenStable:30000' }),
    provideAppInitializer(() => inject(ActualizacionService).iniciar()),
    // Portfolio demo build: wake the sleeping free backend right away (fire-and-forget)
    provideAppInitializer(despertarBackendDemo),
  ],
};
