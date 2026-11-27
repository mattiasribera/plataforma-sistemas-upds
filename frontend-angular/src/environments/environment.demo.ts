/**
 * Portfolio demo build (`ng build --configuration production,demo`, docs/DEMO.md).
 * Same API path: Vercel rewrites `/api/*` to the demo backend, so the app stays same-origin.
 */
export const environment = {
  apiUrl: '/api',
  zonaHoraria: 'America/La_Paz',
  /** The login waits patiently for a cold-starting free backend ("Despertando la demo…") */
  demo: true,
};
