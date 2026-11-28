# Plataforma de operaciones UPDS

**Soporte técnico, laboratorios y auxiliares en una sola PWA.** Sistema interno que reemplazó el
papel y los grupos de WhatsApp del área de Sistemas de la Universidad Privada Domingo Savio (UPDS,
sede Santa Cruz, Bolivia).

[![CI](https://github.com/mattiasribera/plataforma-sistemas-upds/actions/workflows/ci.yml/badge.svg)](https://github.com/mattiasribera/plataforma-sistemas-upds/actions/workflows/ci.yml)
![Angular 22](https://img.shields.io/badge/Angular-22-DD0031?logo=angular&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.162-009688?logo=fastapi&logoColor=white)
![PostgreSQL 16](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![Python 3.12](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![Tailwind CSS 4](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-offline_ready-5A0FC8?logo=pwa&logoColor=white)

![Dashboard de Soporte: atenciones del mes, áreas que más piden y mapa de calor por día](docs/img/dashboard-soporte.webp)

> **Demo en vivo:** [soporte-tecnico-demo.vercel.app](https://soporte-tecnico-demo.vercel.app) · entra con un clic como Jefe, Técnico, Encargado o
> Auxiliar. Los datos son inventados y se reinician cada noche.

---

## El problema

El área de Sistemas de la sede atiende a toda la universidad con dos equipos:

- **Técnicos de soporte**, que resuelven pedidos de las áreas (impresoras, red, cuentas, equipos).
- **Auxiliares de laboratorio**, estudiantes que por turnos abren, cuidan y cierran los
  laboratorios de computación donde se dictan las clases.

Todo se coordinaba con cuadernos, planillas sueltas y mensajes de WhatsApp: nadie sabía cuántas
atenciones hacía cada técnico ni qué áreas pedían más, los laboratorios se asignaban a mano y
chocaban, los cierres de turno se perdían entre mensajes y cubrir a un compañero ausente dependía
de quién leyera el grupo a tiempo.

## La solución

Una sola aplicación web instalable (PWA) con permisos por rol, en producción en la sede y pensada
para usarse tanto desde la PC como desde el celular.

| | |
|---|---|
| **Soporte técnico** | Registro de atenciones (tickets) por área, categoría y técnico; pendientes con motivo (repuesto, garantía…); jerarquía de áreas; horarios y disponibilidad de técnicos; dashboard con tendencias y reportes; importación desde CSV. |
| **Laboratorios** | Tablero de los laboratorios con su estado del día (en orden / revisar / atender hoy), croquis de PCs, ficha por PC con historial, etiquetas QR, software instalado, checklists de apertura y cierre, objetos perdidos y préstamos. |
| **Horario académico** | Calendario semanal por laboratorio, asignación de clases del semestre, eventos y defensas, cesiones de ambientes y detección de conflictos. |
| **Auxiliares** | «Mi turno» con los laboratorios a cargo, atenciones en laboratorio, cierre de turno con reporte que valida el encargado, asignación de turnos, sábados rotativos y **suplencias** (quién cubre a quién, con aprobación). |
| **Gestión** | Inventario de activos e insumos, actas de entrega en PDF, mantenimiento preventivo, vencimientos de licencias, desempeño y reporte semanal (Excel / PDF), auditoría de cambios y sugerencias. |
| **Comunicación** | Avisos dentro de la app (campana con no leídos), anuncios al equipo y estado del equipo «ahora» (disponible / ocupado / fuera de turno). |

<table>
  <tr>
    <td width="50%"><img src="docs/img/atenciones-soporte.webp" alt="Lista de atenciones de soporte agrupadas por día, con estado y técnico"></td>
    <td width="50%"><img src="docs/img/laboratorios.webp" alt="Tablero de laboratorios con estado del día por laboratorio"></td>
  </tr>
  <tr>
    <td><sub>Atenciones de soporte: búsqueda, filtros y pendientes con motivo.</sub></td>
    <td><sub>Tablero de laboratorios: qué revisar hoy, PCs operativas, objetos en custodia.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/img/calendario-laboratorio.webp" alt="Calendario semanal de clases de un laboratorio por bloque horario"></td>
    <td><img src="docs/img/auxiliares-suplencias.webp" alt="Asignación de turnos de auxiliares y suplencias por aprobar"></td>
  </tr>
  <tr>
    <td><sub>Horario académico: clases del semestre por bloque y laboratorio.</sub></td>
    <td><sub>Auxiliares: turnos, sábados rotativos y suplencias con aprobación.</sub></td>
  </tr>
</table>

<p align="center">
  <img src="docs/img/movil-mi-turno.webp" alt="Vista móvil de Mi turno de un auxiliar" width="280">
  &nbsp;&nbsp;
  <img src="docs/img/login.webp" alt="Pantalla de inicio de sesión con los botones de la demo" width="520">
</p>
<p align="center"><sub>«Mi turno» en el celular del auxiliar · inicio de sesión de la demo con un clic por rol.</sub></p>

## Demo en vivo

**[soporte-tecnico-demo.vercel.app](https://soporte-tecnico-demo.vercel.app)** (la primera carga puede tardar ~1 minuto: la API gratuita se duerme cuando no se usa).

- En la pantalla de inicio, **«Entrar como jefe / técnico / encargado / auxiliar»** abre la sesión
  de ese rol sin contraseña. Cada rol ve un menú distinto: el Jefe ve todo, el Técnico su trabajo
  de soporte, el Auxiliar su turno desde el celular.
- Todos los datos son **inventados** (personas, áreas, atenciones, turnos) y están fechados en
  torno a hoy, así que la demo siempre se ve actual.
- **Se reinicia cada noche** (GitHub Actions: borra, migra y vuelve a sembrar). Se puede crear,
  editar y borrar sin miedo.
- Corre en planes gratuitos: el primer acceso tras un rato sin uso puede tardar hasta un minuto
  («Despertando la demo…»).

Detalles de la demo, variables y despliegue: [docs/DEMO.md](docs/DEMO.md).

## Arquitectura

```mermaid
flowchart LR
  subgraph cliente["Navegador / celular"]
    PWA["Angular 22 PWA<br/>signals · Tailwind 4<br/>service worker"]
  end

  subgraph prod["Producción (servidor del campus)"]
    direction TB
    TUN["Túnel saliente<br/>(sin puertos abiertos)"] --> NGX["nginx<br/>SPA + CSP + /api"]
    NGX --> API["FastAPI<br/>uvicorn"]
    API --> PG[("PostgreSQL 16")]
    API --> FILES[("Almacenamiento<br/>de archivos")]
  end

  subgraph demo["Demo pública (planes gratuitos)"]
    direction TB
    VER["Vercel<br/>estáticos + rewrite /api"] --> REN["Render<br/>FastAPI (DEMO_MODE)"]
    REN --> NEON[("Neon Postgres")]
    GHA["GitHub Actions<br/>reset nocturno"] --> NEON
  end

  PWA -->|"HTTPS · REST /api (mismo origen)"| TUN
  PWA -.->|demo| VER
```

Todo corre con **Docker Compose** (Postgres, API y nginx sirviendo el frontend). nginx entrega la
SPA y reenvía `/api` a la API, así el navegador habla con un solo origen y no hace falta CORS. La
app se publica por un túnel saliente, sin abrir puertos en la red del campus. La demo reutiliza la
misma imagen de la API con `DEMO_MODE=true`.

### Decisiones técnicas

- **Migraciones con Alembic, probadas en CI.** 67 migraciones versionan el esquema y los
  catálogos. La CI crea una base vacía, aplica todas, baja la última y la vuelve a aplicar, así un
  `downgrade` roto no llega a producción.
- **Permisos en un solo lugar.** Cada pantalla es un módulo con nivel `sin_acceso < ver < editar`
  por rol, con excepciones por usuario. La regla vive en una función SQL (`horarios.fn_nivel_de`)
  que usan tanto la API como los predicados `fn_puede_*`, para que nunca discrepen. Reemplaza las
  políticas RLS de la versión anterior sobre Supabase, que se movieron a FastAPI.
- **Sesiones revocables.** El JWT lleva `token_version`; cambiar rol o contraseña, o desactivar
  una cuenta, sube la versión y corta todas sus sesiones al instante. Los usuarios activos no
  vuelven a iniciar sesión: un middleware renueva el token en `X-Token-Renovado`, con tope
  absoluto desde el login.
- **Rate limiting** en memoria: fallos de login por cuenta e IP con bloqueo temporal (`429` +
  `Retry-After`) y un tope general por IP para `/api`.
- **Auditoría.** Los cambios esenciales (quién tocó qué, qué se borró) se registran en la misma
  transacción de la operación: si la auditoría falla, no queda la operación a medias.
- **Observabilidad sin datos personales.** Un middleware ASGI agrega `Server-Timing` a cada
  respuesta y registra método, ruta, estado y duración; nunca cuerpos, tokens ni query strings.
- **PWA pensada para la red del campus.** El service worker precarga la app y cachea los catálogos
  (laboratorios, docentes, materias, bloques horarios) con estrategia *freshness*: si la red tarda
  más de 3 s, responde desde la caché.
- **«Casi tiempo real» sin infraestructura extra.** Avisos y anuncios se consultan por sondeo
  liviano (15–30 s) que se pausa con la pestaña oculta. La API también expone un endpoint
  WebSocket (`/ws`, hub en memoria) que difunde cambios de estado del equipo.
- **CSP estricta verificada.** nginx envía una Content-Security-Policy que permite los scripts
  inline por hash; la CI compila producción y falla si un hash no coincide.
- **Modo «Ver como» para QA.** Un desarrollador puede ver la app exactamente como otro rol; es de
  solo lectura (las escrituras se rechazan y las transacciones son `READ ONLY`).
- **Degradación elegante.** Si el almacenamiento de fotos y firmas no está disponible, la API sigue
  funcionando y solo esas funciones responden `503`.

## Calidad

| | |
|---|---|
| Tests del backend (pytest, sobre Postgres real) | **1389** tests en 102 archivos |
| Tests del frontend (Vitest + jsdom) | **581** tests en 97 archivos |
| Lint del backend | `ruff` (versión fijada en la CI) |
| Formato del frontend | Prettier |
| CI (GitHub Actions) | lint → migraciones desde cero → downgrade/upgrade → seed sintético → tests; build de desarrollo y de producción → verificación de hashes CSP |
| Demo | workflow nocturno que reinicia la base de la demo |

La suite del backend trata las deprecaciones de SQLAlchemy como errores, para que una
actualización de dependencias no acumule advertencias en silencio. Los tests nunca usan datos
reales: corren sobre una base terminada en `_test` con un seed sintético.

## Cómo correrlo localmente

Requisitos: Docker, Python 3.12 y Node 24.

**1. Base de datos y API** (desde `backend-fastapi/`):

```bash
docker run -d --rm --name demo-db -e POSTGRES_PASSWORD=demo -p 55432:5432 postgres:16

python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt

export DATABASE_URL=postgresql+psycopg://postgres:demo@localhost:55432/postgres
export JWT_SECRET=local-demo-secret DEMO_MODE=true GOOGLE_LOGIN_ENABLED=false

python -m alembic upgrade head
python scripts/seed_demo.py          # datos inventados; repetirlo no hace nada
python -m uvicorn app.main:app --port 5013
```

**2. Frontend** (desde `frontend-angular/`, en otra terminal):

```bash
npm ci
npx ng serve        # http://localhost:4200, reenvía /api al puerto 5013
```

Abre <http://localhost:4200> y usa los botones «Entrar como…». Para volver a empezar:
`python scripts/reset_demo.py` (borra, migra y siembra de nuevo).

**Tests:**

```bash
# backend: siempre contra una base terminada en _test
docker exec demo-db psql -U postgres -c "create database soporte_test"
export DATABASE_URL=postgresql+psycopg://postgres:demo@localhost:55432/soporte_test
export SEED_PASSWORD=solo-para-tests
python -m alembic upgrade head && python tests/ci_seed.py && python -m pytest -q

# frontend
npx ng test --watch=false
```

Más detalles para desarrollar (login con Google, rate limiting, sesiones, ramas):
[docs/DESARROLLO.md](docs/DESARROLLO.md) y [CONTRIBUTING.md](CONTRIBUTING.md).

## Equipo

Desarrollado por el equipo de Sistemas de la UPDS Santa Cruz:

- **Mattias Ribera**
- **Samira Barrientos**
- **Ismael Franco Ruiz**

## Licencia

Todos los derechos reservados. El código se publica solo para consulta; no se permite usarlo,
copiarlo ni modificarlo sin autorización escrita de los autores. Ver [LICENSE](LICENSE).
