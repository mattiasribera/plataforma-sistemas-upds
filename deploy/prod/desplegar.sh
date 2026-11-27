#!/usr/bin/env bash
# Shared deploy for the upds-prod (production) and upds-dev (development) stacks.
#
# Every run downloads one commit of the (private) repo into its own release under
# <base>/releases/<YYYYmmdd-HHMMSS>-<sha7>, rebuilds the stack from it, runs
# the migrations and checks health. Only a healthy release becomes `current`.
# Any member of the `upds` group (also in `docker`) can run it; each event is
# appended to <base>/bitacora/despliegues.log and sent to the journal.
#
#   environment  base           project    compose dir  default ref  health
#   prod         /srv/upds      upds-prod  deploy/prod  prod  127.0.0.1:4213
#   dev          /srv/upds-dev  upds-dev   deploy/dev   develop      $UPDS_DEV_WEB_BIND:4214
#
# The repo is private: code is fetched over SSH with a read-only GitHub deploy
# key shared by both environments (set up once with
# deploy/prod/configurar-deploy-key.sh). UPDS_DEPLOY_KEY and
# UPDS_DEPLOY_KNOWN_HOSTS override its paths.
set -euo pipefail
umask 002

REPO=mattiasribera/Soporte_Tecnico
REMOTE=git@github.com:$REPO.git
DEPLOY_DIR=/srv/upds/shared/github-deploy
DEPLOY_KEY=${UPDS_DEPLOY_KEY:-$DEPLOY_DIR/id_ed25519}
KNOWN_HOSTS=${UPDS_DEPLOY_KNOWN_HOSTS:-$DEPLOY_DIR/known_hosts}
SETUP_HINT="sudo deploy/prod/configurar-deploy-key.sh (una sola vez, desde un checkout del repo)"
KEEP=5
# Database dumps taken right before each deploy's migrations (~1 MB each).
DUMPS_KEEP=10
HEALTH_SECONDS=60
export TZ=America/La_Paz

usage() {
	cat <<'EOF'
Uso: desplegar.sh [--entorno prod|dev] [--revisar] [rama-o-sha]

Despliega el código de GitHub mattiasribera/Soporte_Tecnico.

  --entorno prod  Producción (proyecto upds-prod, /srv/upds). Rama por
                  defecto: prod. Es el entorno por defecto.
  --entorno dev   Desarrollo (proyecto upds-dev, /srv/upds-dev). Rama por
                  defecto: develop.
  --revisar       Solo revisa: comprueba la deploy key y el acceso a GitHub,
                  resuelve el sha, comprueba acceso a docker y al archivo de
                  secretos, y muestra lo que haría. No cambia nada.
  -h, --help      Muestra esta ayuda.

Antes de migrar respalda la base en <base>/backups/pre-despliegue (guarda
los últimos 10); si el respaldo falla, no migra.

Cada despliegue queda en <base>/releases/<fecha>-<sha7>; <base>/current
apunta al que está corriendo. Si algo falla, `current` no cambia y se
muestra el comando para volver al anterior. Bitácora:
<base>/bitacora/despliegues.log (o `upds-bitacora`).
EOF
}

REVISAR=0
ENTORNO=prod
REF=
while [ $# -gt 0 ]; do
	case $1 in
	-h | --help)
		usage
		exit 0
		;;
	--revisar) REVISAR=1 ;;
	--entorno | --entorno=*)
		if [ "$1" = --entorno ]; then
			[ $# -ge 2 ] || {
				echo "Falta el valor de --entorno (prod o dev)" >&2
				exit 2
			}
			ENTORNO=$2
			shift
		else
			ENTORNO=${1#--entorno=}
		fi
		;;
	-*)
		echo "Opción desconocida: $1" >&2
		usage >&2
		exit 2
		;;
	*) REF=$1 ;;
	esac
	shift
done

case $ENTORNO in
prod)
	BASE=${UPDS_BASE:-/srv/upds}
	PROJECT=upds-prod
	COMPOSE_DIR=deploy/prod
	ENV_NAME=.env.prod
	REF=${REF:-prod}
	WEB_URL=http://127.0.0.1:4213
	;;
dev)
	BASE=${UPDS_BASE:-/srv/upds-dev}
	PROJECT=upds-dev
	COMPOSE_DIR=deploy/dev
	ENV_NAME=.env.dev
	REF=${REF:-develop}
	WEB_URL='' # from UPDS_DEV_WEB_BIND, below
	;;
*)
	echo "Entorno desconocido: $ENTORNO (usá prod o dev)" >&2
	exit 2
	;;
esac
API_CONTAINER=$PROJECT-api-1
DB_CONTAINER=$PROJECT-db-1
DUMPS_DIR=$BASE/backups/pre-despliegue
BITACORA=$BASE/bitacora/despliegues.log
ENV_FILE=$BASE/shared/$ENV_NAME
if [ -z "$WEB_URL" ]; then
	# The dev web port is bound to the team VPN address, kept in .env.dev (never committed).
	BIND=${UPDS_DEV_WEB_BIND:-$(sed -n 's/^UPDS_DEV_WEB_BIND=//p' "$ENV_FILE" 2>/dev/null | tail -n 1)}
	[ -n "$BIND" ] || {
		echo "Falta UPDS_DEV_WEB_BIND (la IP donde escucha el frontend de desarrollo) en $ENV_FILE o en el entorno." >&2
		exit 2
	}
	WEB_URL=http://$BIND:4214
fi

if ! [[ $REF =~ ^[A-Za-z0-9._/-]{1,100}$ ]] || [[ $REF == *..* ]]; then
	echo "Rama o sha inválido: $REF" >&2
	exit 2
fi

START=$(date +%s)
REAL_USER=${SUDO_USER:-${USER:-$(id -un)}}
LOGIN_USER=$(logname 2>/dev/null || echo -)
EFFECTIVE_USER=$(id -un)
SHA=
SHA7=-
RELEASE=-

log_event() {
	local result=$1 detail=${2:-} line
	line="$(date -Iseconds) usuario=$REAL_USER como=$EFFECTIVE_USER logname=$LOGIN_USER ref=$REF sha=$SHA7 release=$RELEASE resultado=$result duracion=$(($(date +%s) - START))s"
	if [ -n "$detail" ]; then
		line="$line motivo=\"$detail\""
	fi
	if ! printf '%s\n' "$line" >>"$BITACORA" 2>/dev/null; then
		echo "Aviso: no se pudo escribir en $BITACORA" >&2
	fi
	logger -t upds-deploy -- "$line" 2>/dev/null || true
}

# Prints the release `current` points to (empty if none).
current_release() {
	if [ -L "$BASE/current" ]; then
		basename "$(readlink "$BASE/current")"
	fi
}

release_sha() {
	sed -n 's/^sha=//p' "$BASE/releases/$1/.despliegue" 2>/dev/null || true
}

PREVIOUS=$(current_release)
PREVIOUS_SHA=
if [ -n "$PREVIOUS" ]; then
	PREVIOUS_SHA=$(release_sha "$PREVIOUS")
fi
PREVIOUS_DIR=$(docker inspect "$API_CONTAINER" --format '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' 2>/dev/null || true)

rollback_hint() {
	if [ -n "$PREVIOUS_SHA" ]; then
		echo "Para volver a la versión anterior ($PREVIOUS):"
		echo "  upds-desplegar --entorno $ENTORNO $PREVIOUS_SHA"
	elif [ -n "$PREVIOUS_DIR" ]; then
		echo "Para volver al stack anterior:"
		echo "  cd $PREVIOUS_DIR && docker compose -p $PROJECT --env-file $ENV_NAME up -d --build"
	fi
}

fail() {
	log_event error "$1"
	echo >&2
	echo "ERROR: $1" >&2
	echo "La versión registrada en $ENTORNO (current) no cambió: ${PREVIOUS:-ninguna}." >&2
	rollback_hint >&2
	exit 1
}

# Scratch space for git (removed on exit) and the ssh command every git call uses.
TMP_GIT=
cleanup() {
	if [ -n "$TMP_GIT" ]; then
		rm -rf -- "$TMP_GIT"
	fi
}
trap cleanup EXIT

# Prints why the deploy key cannot be used (nothing if it can).
deploy_key_problem() {
	if [ ! -r "$DEPLOY_KEY" ]; then
		echo "no se puede leer la deploy key de GitHub $DEPLOY_KEY (¿estás en el grupo upds? si no existe, que un admin ejecute: $SETUP_HINT)"
	elif [ ! -r "$KNOWN_HOSTS" ]; then
		echo "no se puede leer $KNOWN_HOSTS (huellas de github.com); que un admin ejecute: $SETUP_HINT"
	fi
}

# Exports GIT_SSH_COMMAND for the deploy key. ssh ignores a private key its
# owner shares with a group (640), so when the key is ours (e.g. run as root)
# a private 600 copy in the scratch dir is used instead.
setup_git_ssh() {
	local key=$DEPLOY_KEY
	if [ -z "$TMP_GIT" ]; then
		TMP_GIT=$(mktemp -d "${TMPDIR:-/tmp}/upds-desplegar.XXXXXX") || return 1
	fi
	if [ -O "$DEPLOY_KEY" ]; then
		key=$TMP_GIT/id_ed25519
		(umask 077 && cp -- "$DEPLOY_KEY" "$key") || return 1
	fi
	export GIT_SSH_COMMAND="ssh -i '$key' -o IdentitiesOnly=yes -o UserKnownHostsFile='$KNOWN_HOSTS' -o StrictHostKeyChecking=yes -o UpdateHostKeys=no -o BatchMode=yes -o ConnectTimeout=15"
	export GIT_TERMINAL_PROMPT=0
}

# True if GitHub accepts the deploy key for the repo.
remote_reachable() {
	git ls-remote --exit-code "$REMOTE" HEAD >/dev/null 2>&1
}

# Sets SHA/SHA7 from $REF: a full sha as is; else a branch, then a tag (peeled
# to its commit), then an abbreviated sha of a commit on some branch.
resolve_sha() {
	local refs bare
	SHA=
	if [[ $REF =~ ^[0-9a-f]{40}$ ]]; then
		SHA=$REF
	else
		refs=$(git ls-remote "$REMOTE" "refs/heads/$REF" "refs/tags/$REF" "refs/tags/$REF^{}" "$REF" 2>/dev/null) || return 1
		SHA=$(printf '%s\n' "$refs" | awk -v r="$REF" '
			$2 == "refs/heads/" r { h = $1 }
			$2 == "refs/tags/" r "^{}" { p = $1 }
			$2 == "refs/tags/" r { t = $1 }
			$2 == r { x = $1 }
			END { print (h != "" ? h : p != "" ? p : t != "" ? t : x) }')
		if [ -z "$SHA" ] && [[ $REF =~ ^[0-9a-f]{4,39}$ ]]; then
			# ls-remote only knows ref names: fetch the commit graph of every
			# branch (no trees or files) and let git expand the short sha.
			bare=$TMP_GIT/resolver.git
			rm -rf -- "$bare"
			git init -q --bare "$bare" &&
				git -C "$bare" fetch -q --filter=tree:0 "$REMOTE" '+refs/heads/*:refs/heads/*' 2>/dev/null &&
				SHA=$(git -C "$bare" rev-parse -q --verify "$REF^{commit}") || SHA=
		fi
	fi
	[[ $SHA =~ ^[0-9a-f]{40}$ ]] || return 1
	SHA7=${SHA:0:7}
}

# Extracts commit $SHA into $1 exactly as GitHub's tarball did (no .git).
download_release() {
	local dest=$1 repo=$TMP_GIT/repo
	rm -rf -- "$repo"
	git init -q "$repo" &&
		git -C "$repo" fetch -q --depth 1 "$REMOTE" "$SHA" &&
		git -C "$repo" archive --format=tar "$SHA" | tar -x -C "$dest"
}

check_access() {
	local ok=0
	if docker info >/dev/null 2>&1; then
		echo "  docker: acceso ok"
	else
		echo "  docker: SIN acceso (¿estás en el grupo docker?)"
		ok=1
	fi
	if [ -r "$ENV_FILE" ]; then
		echo "  $ENV_NAME: legible"
	else
		echo "  $ENV_NAME: NO legible (¿estás en el grupo upds? cerrá sesión y volvé a entrar)"
		ok=1
	fi
	if [ -w "$BASE/releases" ]; then
		echo "  releases: escribible"
	else
		echo "  releases: NO escribible"
		ok=1
	fi
	if [ -w "$BITACORA" ]; then
		echo "  bitácora: escribible"
	else
		echo "  bitácora: NO escribible"
		ok=1
	fi
	return $ok
}

wait_healthy() {
	local deadline=$(($(date +%s) + HEALTH_SECONDS))
	while :; do
		if curl -fsS -o /dev/null --max-time 5 "$WEB_URL/" &&
			curl -fsS -o /dev/null --max-time 5 "$WEB_URL/api/auth/config"; then
			return 0
		fi
		[ "$(date +%s)" -lt "$deadline" ] || return 1
		sleep 3
	done
}

# Dump the database before migrating, so a bad migration can be undone. A dump
# that pg_restore cannot list is not a backup: the deploy stops before migrating.
dump_before_migrations() {
	local f
	f=$DUMPS_DIR/$PROJECT-$RELEASE.dump
	(umask 027 && mkdir -p "$DUMPS_DIR") || return 1
	(umask 027 && docker exec "$DB_CONTAINER" sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' >"$f.part") &&
		docker exec -i "$DB_CONTAINER" pg_restore --list <"$f.part" >/dev/null &&
		mv "$f.part" "$f" || {
		rm -f "$f.part"
		return 1
	}
	echo "Respaldo previo: $f"
	ls -1t "$DUMPS_DIR"/*.dump | tail -n +$((DUMPS_KEEP + 1)) | xargs -r rm -f
}

run_migrations() {
	local try
	for try in 1 2 3 4 5; do
		if docker exec -w /app "$API_CONTAINER" alembic upgrade head; then
			return 0
		fi
		echo "Migraciones: intento $try falló, reintento en 5 s..." >&2
		sleep 5
	done
	return 1
}

prune_releases() {
	local current=$1 previous=$2 dirs=() d i
	for d in "$BASE"/releases/*/; do
		[ -d "$d" ] && dirs+=("$(basename "$d")")
	done
	for ((i = 0; i < ${#dirs[@]} - KEEP; i++)); do
		d=${dirs[i]}
		if [ "$d" = "$current" ] || [ "$d" = "$previous" ]; then
			continue
		fi
		if rm -rf -- "${BASE:?}/releases/$d"; then
			echo "Release antigua eliminada: $d"
			log_event podado "release $d"
		else
			echo "Aviso: no se pudo eliminar la release $d" >&2
		fi
	done
}

if [ "$REVISAR" = 1 ]; then
	echo "Revisión de $ENTORNO (no se cambia nada)"
	problem=$(deploy_key_problem)
	if [ -n "$problem" ]; then
		echo "  deploy key: $problem"
		log_event revisar "deploy key no legible"
		exit 1
	fi
	echo "  deploy key: legible ($DEPLOY_KEY)"
	setup_git_ssh || {
		echo "  no se pudo preparar git/ssh"
		exit 1
	}
	if remote_reachable; then
		echo "  github: acceso ok (git ls-remote $REMOTE)"
	else
		echo "  github: SIN acceso a $REMOTE (¿la deploy key está agregada en GitHub? ver /srv/upds/shared/guias/deploy-prod.md, \"Repositorio privado: deploy key\")"
		log_event revisar "github no accesible"
		exit 1
	fi
	if resolve_sha; then
		echo "  $REF -> $SHA"
	else
		echo "  No se pudo resolver '$REF' en GitHub"
		log_event revisar "no se pudo resolver la ref"
		exit 1
	fi
	status=0
	check_access || status=1
	echo "  en $ENTORNO (current): ${PREVIOUS:-ninguna}${PREVIOUS_SHA:+ ($PREVIOUS_SHA)}"
	echo "  stack actual (api): ${PREVIOUS_DIR:-no encontrado}"
	echo "Haría:"
	echo "  1. descargar $REPO@$SHA7 en $BASE/releases/<fecha>-$SHA7"
	echo "  2. desde $COMPOSE_DIR: docker compose -p $PROJECT --env-file $ENV_NAME up -d db, y luego"
	echo "     up -d --build --no-deps --force-recreate api horarios"
	echo "  3. docker exec -w /app $API_CONTAINER alembic upgrade head"
	echo "  4. comprobar $WEB_URL/ y /api/auth/config (hasta ${HEALTH_SECONDS} s)"
	echo "  5. apuntar current a la nueva release y dejar las últimas $KEEP"
	log_event revisar "$([ $status = 0 ] && echo listo || echo 'faltan permisos')"
	exit $status
fi

exec 9>>"$BASE/.lock"
if ! flock -w 10 9; then
	echo "Hay otro despliegue en curso. Esperá a que termine (ver upds-bitacora 1)." >&2
	exit 1
fi

problem=$(deploy_key_problem)
[ -z "$problem" ] || fail "$problem"
setup_git_ssh || fail "no se pudo preparar git/ssh"
resolve_sha || {
	SHA7=-
	fail "no se pudo resolver '$REF' en GitHub"
}
RELEASE=$(date +%Y%m%d-%H%M%S)-$SHA7
REL_DIR=$BASE/releases/$RELEASE
log_event inicio
echo "Desplegando $REF ($SHA7) en $ENTORNO como $RELEASE"

check_access >/dev/null || fail "faltan permisos (ejecutá: desplegar.sh --revisar)"

mkdir "$REL_DIR" || fail "no se pudo crear $REL_DIR"
download_release "$REL_DIR" || fail "falló la descarga (git fetch) o extracción del código"
printf 'sha=%s\nref=%s\nentorno=%s\nusuario=%s\nfecha=%s\n' "$SHA" "$REF" "$ENTORNO" "$REAL_USER" "$(date -Iseconds)" >"$REL_DIR/.despliegue"
[ -f "$REL_DIR/$COMPOSE_DIR/docker-compose.yml" ] || fail "la release no tiene $COMPOSE_DIR/docker-compose.yml"
ln -sfn "$ENV_FILE" "$REL_DIR/$COMPOSE_DIR/$ENV_NAME" || fail "no se pudo enlazar $ENV_NAME"

# db is recreated only when its own config changes; api and horarios always run
# from this release, even when the images did not change.
(cd "$REL_DIR/$COMPOSE_DIR" &&
	docker compose -p "$PROJECT" --env-file "$ENV_NAME" up -d db &&
	docker compose -p "$PROJECT" --env-file "$ENV_NAME" up -d --build --no-deps --force-recreate api horarios) ||
	fail "docker compose up falló"
dump_before_migrations || fail "no se pudo respaldar la base antes de migrar"
run_migrations || fail "alembic upgrade head falló"
wait_healthy || fail "el sitio no respondió bien en ${HEALTH_SECONDS} s"

ln -sfn "releases/$RELEASE" "$BASE/.current.tmp"
mv -Tf "$BASE/.current.tmp" "$BASE/current"
log_event ok
echo "Listo: $RELEASE en $ENTORNO (current)."
prune_releases "$RELEASE" "$PREVIOUS"
