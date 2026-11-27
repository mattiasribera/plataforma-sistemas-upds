# Cómo trabajamos

Guía corta para quienes desarrollan y despliegan el sistema (el equipo de desarrollo).

Paso a paso para trabajar en la VM: `/srv/upds/shared/guias/GUIA.md` (en la VM, `~/GUIA-UPDS.md`).

## Entornos

Los dos corren en la VM `upds` con el mismo script de despliegue.

| | Producción | Desarrollo |
|---|---|---|
| URL | <https://app.example.com> | <http://192.0.2.10:4214> (solo por Tailscale) |
| Rama | `prod` | `develop` |
| Proyecto compose | `upds-prod` | `upds-dev` |
| Carpeta | `/srv/upds` | `/srv/upds-dev` |
| Postgres | `127.0.0.1:5435` (en la VM) | `127.0.0.1:5436` (en la VM) |
| Archivos (fotos, firmas) | NAS (`/mnt/nas-stupds`, en el contenedor `/mnt/vm/nas-stupds`) | disco local (`/srv/upds-dev/data`, en el contenedor `/app/data`) |
| Desplegar | `upds-desplegar` (manual) | automático al fusionar en `develop` (~5 min); a mano: `upds-desplegar --entorno dev` |

Desarrollo no comparte nada con producción: tiene su propia base, sus propios secretos
(otro `JWT_SECRET`), no usa el NAS ni el túnel de Cloudflare. Sus datos son una copia de
producción que se refresca con `sudo upds-dev-refrescar` (toma el último respaldo diario).
Las fotos y firmas de producción no se copian.

Si el NAS está caído, producción sigue funcionando: la API arranca igual y solo las
funciones con archivos (fotos, firmas, PDF de actas firmadas) responden 503 "El
almacenamiento de archivos no está disponible". Cuando el NAS vuelve, los archivos
funcionan de nuevo en unos segundos, sin reiniciar nada.

En desarrollo **no funciona el inicio de sesión con Google** (Google no acepta orígenes HTTP
con IP): entra con usuario y contraseña.

**Desarrollo es solo de integración**: corre exactamente lo que está fusionado en `develop` y
solo cambia con el despliegue automático, `upds-desplegar --entorno dev` o
`sudo upds-dev-refrescar`. **Nadie lo edita a
mano**: ni archivos en `/srv/upds-dev`, ni `docker compose` sobre `upds-dev`, ni migraciones de
tu rama, ni bases extra en su Postgres. Lo que todavía no está fusionado se prueba en tu
**sandbox** personal (`upds-back`, ver [Tu backend propio](#tu-backend-propio-sandbox)).

## Ramas y flujo

1. Actualiza `develop` y crea tu rama: `feat/<tema>` o `fix/<tema>`.
2. Prueba tu rama en **tu propio entorno**: `upds-front` (frontend contra desarrollo) y, si
   cambias el backend o las migraciones, `upds-back` + `upds-front --backend propio`.
3. Haz commits pequeños con [Conventional Commits](https://www.conventionalcommits.org/)
   (`feat: ...`, `fix: ...`, `docs: ...`), en inglés.
4. Abre un PR hacia `develop`. La CI decide (más la aprobación de otra persona).
5. Cuando se fusiona, desarrollo se despliega solo en unos 5 minutos (dev.example.com);
   prueba ahí la integración con lo de los demás.
6. Para publicar, abre un PR de release `develop` → `prod`. Al fusionarlo, despliega
   producción (`upds-desplegar`).

```text
rama → tu sandbox (upds-back / upds-front) → PR (CI + 1 aprobación) → develop
     → despliegue automático en desarrollo → PR de release → prod → upds-desplegar
```

```sh
git switch develop && git pull
git switch -c feat/mi-cambio
# ...cambios, tests, commits...
git push -u origin feat/mi-cambio
gh pr create --base develop
```

## Revisión

`develop` y `prod` están protegidas: no se puede hacer push directo. Cada PR necesita:

- **1 aprobación** de otra persona del equipo (una aprobación se pierde si subes más commits).
- **CI en verde**: los checks `backend` (ruff, migraciones desde cero y la suite completa sobre
  datos sintéticos) y `frontend` (build de Angular).

Antes de abrir el PR, corre lo mismo que la CI:

```sh
cd backend-fastapi && ruff check .
cd frontend-angular && npx ng build --configuration development
```

## Tu entorno en la VM

Cada persona trabaja en su propio usuario y su propio clon dentro de la VM, desde su casa
(por Tailscale). El frontend corre en la VM y usa la API de **desarrollo**: sus datos son una
copia de producción, nunca producción.

**Una sola vez, en tu PC con Windows:**

1. Instala [Tailscale](https://tailscale.com/download) (entra con la cuenta del equipo) y
   [VS Code](https://code.visualstudio.com/) con la extensión **Remote - SSH**.
2. Agrega la VM a `C:\Users\<tú>\.ssh\config` (en VS Code: *Remote-SSH: Open SSH Configuration File*):

   ```text
   Host upds-vm
       HostName 192.0.2.10
       User tu_usuario
   ```

3. Conéctate (*Remote-SSH: Connect to Host* → `upds-vm`) con tu contraseña de la VM.
4. Opcional, para no escribir la contraseña: en PowerShell crea tu clave y cópiala a la VM.

   ```powershell
   ssh-keygen -t ed25519      # Enter en todo si no existe ~/.ssh/id_ed25519
   type $env:USERPROFILE\.ssh\id_ed25519.pub | ssh upds-vm "umask 077; mkdir -p ~/.ssh; cat >> ~/.ssh/authorized_keys"
   ```

**Una sola vez, en la VM** (terminal de VS Code):

```sh
upds-preparar --nombre "Tu Nombre" --correo tu-correo-de-github@ejemplo.com
```

Configura git, crea tu clave SSH de la VM y te muestra la clave pública para pegarla en
<https://github.com/settings/ssh/new> (título `VM UPDS`), clona el repo en `~/Soporte_Tecnico`
(rama `develop`) e instala las dependencias del frontend. Después de agregar la clave en GitHub,
ejecútalo otra vez: solo hace lo que falta. `upds-preparar --revisar` comprueba sin cambiar nada.
Opcional, para PRs desde la terminal: `gh auth login`.

**Cada día:**

```sh
upds-front                    # frontend en http://localhost:<tu puerto>, /api -> desarrollo
# si tu rama cambia el backend o las migraciones:
upds-back                     # tu API + tu Postgres (sandbox)
upds-front --backend propio   # frontend, /api -> tu sandbox
upds-front --host 192.0.2.10 # escucha en la IP de Tailscale (sin túnel; lo ve toda esa red)
```

| Usuario | Frontend | API sandbox | Postgres sandbox |
|---|---|---|---|
| dev1 | 4201 | 5201 | 5441 |
| dev2 | 4202 | 5202 | 5442 |
| dev3 | 4203 | 5203 | 5443 |

VS Code reenvía el puerto solo: abre `http://localhost:<tu puerto>` en tu navegador (sin
VS Code: `ssh -L 4202:localhost:4202 upds-vm`). Los cambios se recargan al guardar; `Ctrl+C`
lo detiene. Entra con usuario y contraseña (Google no funciona en desarrollo).

Luego: rama desde `develop`, commits, push y PR (ver [Ramas y flujo](#ramas-y-flujo)). Abre en
VS Code la carpeta `~/Soporte_Tecnico`. Necesitas estar en los grupos `upds` y `docker`
(compruébalo con `id`); si te acaban de agregar, cierra la sesión y vuelve a entrar.

## Frontend contra la API de desarrollo, fuera de la VM

Desde tu equipo (conectado a Tailscale), con Node 24:

```sh
cd frontend-angular
npm ci
npm run start:dev      # http://localhost:4200, /api va a la API de desarrollo
```

`npm run start:dev` usa `proxy.dev.conf.json` (`/api` → `http://192.0.2.10:4214`). `npm start`
sigue usando `proxy.conf.json` (API local en `127.0.0.1:5013`).

## Tu backend propio (sandbox)

`upds-back` levanta, en la VM, **tu** API y **tu** Postgres (proyecto compose `upds-<tu usuario>`),
separados del entorno de desarrollo compartido:

- La API corre tu clon `~/Soporte_Tecnico/backend-fastapi` con recarga automática: guardas y se
  reinicia. Al arrancar aplica las migraciones de tu rama (`alembic upgrade head`).
- Tu base es tuya: puedes migrar, romperla y rehacerla sin afectar a nadie.
- Secretos propios en `~/.config/upds/sandbox.env` (solo tú puedes leerlo). Nunca son los de
  producción ni los de desarrollo.
- Puertos solo en `127.0.0.1` (tabla de arriba). Google no funciona: usuario y contraseña.

```sh
upds-back                 # levanta o actualiza tu sandbox (la primera vez construye la imagen)
upds-back --actualizar    # tu clon := develop al día + sandbox arriba (avisa deps y migraciones)
upds-back --desde-dev     # tu base := copia de la base de desarrollo + tus migraciones
upds-back --reiniciar-db  # tu base vacía + tus migraciones (sin usuarios para entrar)
upds-back --desde-dump F  # tu base := un dump (pg_dump -Fc) que puedas leer
upds-back --estado        # contenedores, salud y migración actual
upds-back --logs          # logs de tu API (Ctrl+C sale)
upds-back --parar         # lo detiene; tus datos se conservan
upds-front --backend propio
```

Para entrar necesitas usuarios: la primera vez usa `upds-back --desde-dev` (son los mismos
usuarios y contraseñas de desarrollo). Detén tu sandbox cuando no lo uses: la VM es compartida.

**Tests contra una base real**: usa una copia `_test` dentro de **tu** Postgres (los tests se
niegan a correr sobre una base que no termine en `_test`) y córrelos dentro de tu API:

```sh
docker exec upds-$USER-db-1 sh -c 'dropdb -U "$POSTGRES_USER" --if-exists soporte_upds_test &&
  createdb -U "$POSTGRES_USER" soporte_upds_test &&
  pg_dump -U "$POSTGRES_USER" -Fc "$POSTGRES_DB" |
  pg_restore -U "$POSTGRES_USER" -d soporte_upds_test --no-owner'
docker exec -w /app upds-$USER-api-1 sh -c \
  'DATABASE_URL=${DATABASE_URL%/*}/soporte_upds_test python -m pytest -q tests/test_algo.py'
```

**Tests como en la CI** (base vacía + datos sintéticos, sin copia de prod): un Postgres 16
desechable, `alembic upgrade head` desde cero y la semilla `tests/ci_seed.py` (usuarios y
áreas de mentira; las contraseñas salen de `SEED_PASSWORD`). Desde `backend-fastapi/`:

```sh
docker run -d --rm --name upds-ci-db -e POSTGRES_USER=ci -e POSTGRES_PASSWORD=ci \
  -e POSTGRES_DB=soporte_ci_test -p 127.0.0.1:55432:5432 postgres:16
export DATABASE_URL=postgresql+psycopg://ci:ci@127.0.0.1:55432/soporte_ci_test \
  JWT_SECRET=ci-only-jwt-secret-not-used-anywhere-else SEED_PASSWORD=ci-only-password
python -m alembic upgrade head && python tests/ci_seed.py && python -m pytest -q
docker stop upds-ci-db
```

Desde tu PC sin la VM, el repo trae un `.devcontainer/` (Python 3.12 + Node 24, como la CI)
para VS Code *Dev Containers*.

## Desplegar

```sh
upds-desplegar --entorno dev --revisar   # comprueba accesos, no cambia nada
upds-desplegar --entorno dev             # despliega develop (otra rama / sha: ver abajo)
upds-desplegar --revisar                 # producción, solo revisar
upds-desplegar                           # despliega prod en producción
sudo upds-dev-refrescar                  # base de desarrollo := último respaldo de producción
```

Cada despliegue baja el commit de GitHub a una carpeta nueva (`releases/`), reconstruye,
migra y comprueba que el sitio responda. Solo entonces cambia `current`. Si falla, el sitio
sigue con la versión anterior y el script te muestra cómo volver atrás.

Desarrollo se despliega solo: cada ~5 minutos la VM compara `develop` en GitHub con lo que
corre en desarrollo y, si cambió, ejecuta el mismo despliegue (usuario `upds-auto` en la
bitácora). Si el despliegue de un commit falla, se reintenta hasta 3 veces, con al menos 30
minutos entre intentos; después espera a que `develop` avance (o a un despliegue manual). Si un
commit cambia `deploy/dev/docker-compose.yml` o un Dockerfile, **no se despliega solo**: alguien
lo revisa y lo despliega a mano con `upds-desplegar --entorno dev`. La protección de `develop`
(aprobación + CI) es el control principal de lo que llega a la VM. Producción sigue siendo
manual.

Para dejar desarrollo en otra rama o sha hay que pausar antes el despliegue automático (si no,
en 5 minutos vuelve a `develop`) y reactivarlo al terminar:

```sh
sudo systemctl disable --now upds-dev-autodesplegar.timer   # pausar (admin)
upds-desplegar --entorno dev <rama-o-sha>
sudo systemctl enable --now upds-dev-autodesplegar.timer    # reactivar al terminar
```

```sh
upds-dev-autodesplegar --revisar                    # qué haría ahora, sin desplegar
journalctl -u upds-dev-autodesplegar.service -n 50  # últimas pasadas
```

Despliega producción solo lo que ya pasó por `develop`, por desarrollo y por un PR de release.

## Bitácora

Todo despliegue (de producción y de desarrollo) queda registrado con tu usuario (los
automáticos de desarrollo, con `upds-auto`):

```sh
upds-bitacora          # últimos 7 días: despliegues, [despliegue-dev], eventos de docker
upds-bitacora 1        # último día
sudo upds-bitacora 1   # además SSH, sudo y auditoría
```

## Qué nunca hacer

- Editar archivos en `/srv/upds` o `/srv/upds-dev` a mano: todo cambio entra por un PR y un
  despliegue.
- Tocar el entorno de desarrollo compartido fuera de `upds-desplegar --entorno dev` y
  `sudo upds-dev-refrescar`: nada de `docker compose` sobre `upds-dev`, `alembic` de tu rama ni
  bases nuevas en su Postgres. Para eso está tu sandbox (`upds-back`).
- Tocar el sandbox de otra persona (`upds-<otro usuario>-*`).
- Hacer push directo, force push o borrar `develop` o `prod`.
- Leer, copiar o mostrar `.env.prod`, tokens o credenciales (`/srv/upds/shared`, `/etc/stupds`).
  Tampoco los pegues en PRs, issues ni chats.
- Usar la base de producción para pruebas, ni `docker compose down -v` en ningún entorno.
- Tocar los contenedores `upds-prod-*` o `upds-cloudflared`, el montaje `/mnt/nas-stupds` o los
  respaldos.

Detalle técnico: `/srv/upds/shared/guias/deploy-prod.md` (producción) y `/srv/upds/shared/guias/deploy-dev.md` (desarrollo).
