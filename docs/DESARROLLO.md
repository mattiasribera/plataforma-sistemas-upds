# Guía de desarrollo

Detalles técnicos para quien trabaja en el código. La presentación del proyecto está en el
[README](../README.md); el flujo de trabajo del equipo, en [CONTRIBUTING.md](../CONTRIBUTING.md); la
demo pública, en [DEMO.md](DEMO.md).

## Estructura

```
backend-fastapi/    API FastAPI + SQLAlchemy, migraciones alembic (alembic/), tests (tests/)
frontend-angular/   App Angular 22 (src/app/core, compartido, paginas), Dockerfile + nginx
deploy/prod/        Stack de producción (docker compose) y su script de despliegue
deploy/dev/         Stack de desarrollo y el autodespliegue de develop
```

## Comandos frecuentes

- Tests del backend: siempre sobre una base terminada en `_test`, nunca la real (ver
  `CONTRIBUTING.md`).
- Build del frontend: `cd frontend-angular && npx ng build --configuration development`.
- Desarrollo del frontend con `ng serve`: `frontend-angular/README.md`.

El sistema no incluye funciones de inteligencia artificial. La migración `0049_drop_legacy_ia`
elimina las tablas heredadas de la versión anterior.

## Iniciar sesión con Google

El login muestra el botón oficial "Iniciar sesión con Google" (Google Identity Services) debajo del
formulario. El navegador recibe un ID token de Google y lo manda a `POST /api/auth/google`; la API
verifica la firma con las claves públicas de Google (JWKS, en caché), `aud`, `iss`, `exp` y
`email_verified`, y busca la cuenta en este orden:

1. Cuenta vinculada a esa cuenta de Google (`Usuarios.GoogleSub` = `sub` del token): entra
   aunque el correo de Google sea otro (desactivada → 403).
2. Cuenta de `Usuarios` con ese correo: entra y, la primera vez, queda vinculada a esa cuenta de Google.
3. Un perfil importado sin vincular (`horarios.perfiles`, activo, rol `auxiliar` o `encargado`) con
   ese correo: se crea la cuenta sin contraseña (solo entra con Google), ya vinculada, y queda en la
   auditoría.
4. Cualquier otra cuenta de Google: se crea una cuenta **Invitado** (sin contraseña, sin acceso) que
   espera en `/espera`; los Encargados y el Jefe reciben un aviso `cuenta_en_espera` (una sola vez) y
   la habilitan en Auxiliares → «Cuentas de auxiliares» → «Habilitar como auxiliar» (o el Jefe en
   Usuarios). Al cambiar el rol se revocan sus sesiones: la pantalla de espera pide volver a iniciar
   sesión. Un perfil importado sin vincular que no califica (admin, inactivo…) sigue con 403.

Vincular la propia cuenta: «Mi cuenta» → «Cuenta de Google» (`/cuenta/google`) muestra el estado y
el botón de Google (`POST /api/auth/google/vincular`); «Desvincular» llama a
`DELETE /api/auth/google/vincular`. Se rechaza (409) una cuenta de Google ya vinculada a otro usuario
o cuyo correo es el de otro usuario. El Jefe ve el correo de Google vinculado en Usuarios y puede
desvincularlo (`DELETE /api/asignacion/usuarios/{perfil_id}/google`). Todo queda en la auditoría;
desvincular no cierra sesiones (el vínculo solo cuenta al entrar).

Configuración (variables de la API, opcionales; vacías = valor por defecto):

- `GOOGLE_CLIENT_ID`: client ID público (OAuth, tipo Web) de tu proyecto de Google Cloud. Por defecto un
  placeholder (`CHANGE_ME...`): sin configurarlo, usa `GOOGLE_LOGIN_ENABLED=false`. Orígenes
  autorizados en Google Cloud: `https://app.example.com`, `http://localhost:4200`,
  `http://localhost:4213`. No usa client secret ni redirect URIs.
- `GOOGLE_LOGIN_ENABLED`: `false` apaga el login con Google (el endpoint responde 404 y el botón no
  aparece). Por defecto `true`.

Rate limiting (en memoria, la API corre en un solo proceso):

- Login y cambio de contraseña: 5 fallos por cuenta desde una misma IP, o `LOGIN_IP_MAX_FAILURES`
  (100) fallos por IP sumando cuentas, bloquean 15 minutos (`429` con `Retry-After`). Un login
  correcto limpia los fallos de esa cuenta.
- Toda `/api`: `RATE_LIMIT_API_PER_MINUTE` (1200) pedidos por minuto por IP. `/health` y el
  WebSocket quedan fuera.
- `RATE_LIMIT_TRUSTED_IPS`: IPs separadas por coma sin tope por IP (la IP pública del campus, que
  comparten todos); el límite por cuenta sigue. `RATE_LIMIT_ENABLED=false` lo apaga.
- La IP del cliente sale de `CF-Connecting-IP` (Cloudflare la reescribe siempre). Solo es confiable
  mientras la API se alcance únicamente por el túnel de Cloudflare.

Sesión: el JWT dura 30 días. Si tiene más de un día, cada respuesta 2xx de `/api/` trae uno nuevo
en `X-Token-Renovado` (el frontend lo guarda solo), hasta un tope de 90 días desde el login; ahí
hay que volver a entrar. Un token sin `token_version` se rechaza.

En la VM se ponen en `/srv/upds/shared/.env.prod` (la API lo carga con `env_file`).
`GET /api/auth/config` devuelve `{google_client_id, google_enabled}` para la página de login.

Navegador: nginx envía una CSP que bloquea (`frontend-angular/security-headers.conf`); debe permitir `https://accounts.google.com`
en `script-src`, `frame-src` y `connect-src`, y `https://accounts.google.com/gsi/style` en
`style-src`. El service worker de Angular no cachea el script de Google (es de otro origen y
`ngsw-config.json` no lo lista). Si el script no carga (sin conexión), el botón no se muestra y el
formulario con contraseña sigue funcionando.

Probarlo desde otra PC: Google solo acepta los orígenes autorizados, así que hay que abrir la app
como `http://localhost:4213` (por ejemplo con un túnel SSH `ssh -L 4213:localhost:4213 <host>`).
Mientras la pantalla de consentimiento OAuth esté en modo Testing, la cuenta de Gmail tiene que
estar agregada como usuario de prueba, y su correo tiene que existir como cuenta o como perfil
importado.

## Ramas

- `prod`: rama de producción (<https://app.example.com>).
- `develop`: rama de integración, desplegada en el entorno de desarrollo de la VM.
- Las ramas de feature salen de `develop` y abren PR hacia `develop`; a producción se llega con un
  PR de release `develop` → `prod`. Ambas ramas están protegidas (1 aprobación + CI verde).
- Flujo completo, entornos y despliegue: [CONTRIBUTING.md](../CONTRIBUTING.md).
- Trabajar desde tu casa en la VM (VS Code + `upds-preparar` + `upds-front`): [CONTRIBUTING.md › Tu entorno en la VM](../CONTRIBUTING.md#tu-entorno-en-la-vm).
- `main` y `feat/sistemas-upds-dev` conservan el histórico completo (Django, prod anterior).
