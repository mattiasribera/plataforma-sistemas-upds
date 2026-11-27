#!/usr/bin/env bash
# Installs (idempotently) the development environment layout /srv/upds-dev and
# the shared deploy commands on the VM. Run as root from a checkout of the repo:
#
#   sudo deploy/dev/instalar.sh [repo-root]
#
# It never touches the production stack, its database, the NAS or the tunnel.
# The dev secrets file is generated once with new random values and never
# printed; an existing one is kept as is.
set -euo pipefail

SRC=${1:-$(cd "$(dirname "$0")/../.." && pwd)}
BASE=/srv/upds-dev
GROUP=upds

[ "$(id -u)" = 0 ] || {
	echo "Ejecutar como root (sudo)." >&2
	exit 1
}
[ -f "$SRC/deploy/prod/desplegar.sh" ] && [ -f "$SRC/deploy/dev/docker-compose.yml" ] || {
	echo "No encuentro deploy/prod/desplegar.sh y deploy/dev/ en $SRC" >&2
	exit 1
}
getent group "$GROUP" >/dev/null || {
	echo "Falta el grupo $GROUP: instalá antes deploy/prod/bitacora/instalar.sh" >&2
	exit 1
}

say() { printf '== %s\n' "$*"; }

say "estructura $BASE"
install -d -o root -g "$GROUP" -m 2775 "$BASE" "$BASE/releases" "$BASE/data"
install -d -o root -g "$GROUP" -m 2750 "$BASE/shared"
install -d -o root -g "$GROUP" -m 2770 "$BASE/bitacora"
[ -e "$BASE/.lock" ] || install -o root -g "$GROUP" -m 664 /dev/null "$BASE/.lock"
if [ ! -e "$BASE/bitacora/despliegues.log" ]; then
	install -o root -g "$GROUP" -m 664 /dev/null "$BASE/bitacora/despliegues.log"
fi
chattr +a "$BASE/bitacora/despliegues.log" 2>/dev/null ||
	echo "AVISO: sin chattr +a; despliegues.log queda 664" >&2

say "secretos de dev"
ENV_FILE=$BASE/shared/.env.dev
if [ -e "$ENV_FILE" ]; then
	echo "$ENV_FILE ya existe; no se toca"
else
	tmp=$(mktemp "$BASE/shared/.env.dev.XXXXXX")
	{
		echo "POSTGRES_USER=soporte_dev"
		echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)"
		echo "POSTGRES_DB=soporte_upds_dev"
		echo "JWT_SECRET=$(openssl rand -hex 32)"
		echo "ASIGNACION_DATA_DIR=/app/data/asignacion"
		# Google rejects plain-HTTP IP origins, so dev uses password login only.
		echo "GOOGLE_LOGIN_ENABLED=false"
	} >"$tmp"
	chown root:"$GROUP" "$tmp"
	chmod 640 "$tmp"
	mv "$tmp" "$ENV_FILE"
	echo "generado $ENV_FILE (valores nuevos, no se muestran)"
fi

say "comandos compartidos"
install -o root -g "$GROUP" -m 755 "$SRC/deploy/prod/desplegar.sh" /srv/upds/desplegar.sh
install -o root -g root -m 755 "$SRC/deploy/dev/upds-desplegar" /usr/local/bin/upds-desplegar
install -o root -g root -m 755 "$SRC/deploy/dev/upds-dev-refrescar" /usr/local/bin/upds-dev-refrescar
install -o root -g root -m 755 "$SRC/deploy/prod/bitacora/upds-bitacora" /usr/local/bin/upds-bitacora

say "sudoers"
tmp=$(mktemp)
install -m 440 "$SRC/deploy/dev/upds-dev.sudoers" "$tmp"
if visudo -cf "$tmp" >/dev/null 2>&1; then
	install -o root -g root -m 440 "$tmp" /etc/sudoers.d/upds-dev
else
	echo "visudo rechaza upds-dev.sudoers; no se instala" >&2
	rm -f "$tmp"
	exit 1
fi
rm -f "$tmp"

say "auditd"
if command -v augenrules >/dev/null; then
	install -o root -g root -m 640 "$SRC/deploy/dev/upds-dev.rules" /etc/audit/rules.d/upds-dev.rules
	augenrules --load >/dev/null
fi

if [ ! -f /srv/upds/shared/github-deploy/id_ed25519 ]; then
	echo "AVISO: falta la deploy key de GitHub (el repo es privado); creala una vez con: sudo $SRC/deploy/prod/configurar-deploy-key.sh" >&2
fi
say "listo (desplegá con: upds-desplegar --entorno dev)"
