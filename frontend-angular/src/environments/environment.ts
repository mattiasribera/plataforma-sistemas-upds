/**
 * Configuración del entorno.
 */
export const environment = {
  /** Base URL of the FastAPI backend (dev: relative, served through proxy.conf.json) */
  apiUrl: '/api',
  /** Zona horaria de la universidad (para "ocupado ahora") */
  zonaHoraria: 'America/La_Paz',
  /** Portfolio demo build (`ng build --configuration production,demo`, see docs/DEMO.md) */
  demo: false,
};
