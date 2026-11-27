#!/usr/bin/env bash
# Installs (idempotently) the automatic deploy of `develop` to the dev stack:
# the system user upds-auto, /usr/local/sbin/upds-dev-autodesplegar and the
# systemd units upds-dev-autodesplegar.{service,timer}, then enables the timer.
# Run as root from a checkout of the repo:
#
#   sudo deploy/dev/instalar-autodespliegue.sh [repo-root]
#
# Unlike deploy/dev/instalar.sh it does not reinstall /srv/upds/desplegar.sh or
# any other shared command; it needs them installed already. It never touches
# production units, paths or the upds-prod compose project.
#
# Order: the timer is disabled first and enabled only after a check passes, so
# it never stays enabled after a failed check. The check is the real service
# run once with `--revisar` (a runtime drop-in replaces ExecStart only), so it
# runs as upds-auto inside exactly the unit's sandbox without repeating its
# hardening here.
# To pause: sudo systemctl disable --now upds-dev-autodesplegar.timer
set -euo pipefail

SRC=${1:-$(cd "$(dirname "$0")/../.." && pwd)}
BASE=/srv/upds-dev
USER_NAME=upds-auto
HOME_DIR=/var/lib/upds-auto
UNITS=/etc/systemd/system
SERVICE=upds-dev-autodesplegar.service
TIMER=upds-dev-autodesplegar.timer
BIN=/usr/local/sbin/upds-dev-autodesplegar
DROPIN_DIR=/run/systemd/system/$SERVICE.d
DROPIN=$DROPIN_DIR/revisar.conf

[ "$(id -u)" = 0 ] || {
	echo "Ejecutar como root (sudo)." >&2
	exit 1
}
for f in upds-dev-autodesplegar "$SERVICE" "$TIMER" upds-dev.rules; do
	[ -f "$SRC/deploy/dev/$f" ] || {
		echo "No encuentro deploy/dev/$f en $SRC" >&2
		exit 1
	}
done
for need in /srv/upds/desplegar.sh "$BASE/releases" "$BASE/.lock" "$BASE/bitacora/despliegues.log"; do
	[ -e "$need" ] || {
		echo "Falta $need: instalá antes el entorno de desarrollo (sudo deploy/dev/instalar.sh)" >&2
		exit 1
	}
done
for group in upds docker; do
	getent group "$group" >/dev/null || {
		echo "Falta el grupo $group" >&2
		exit 1
	}
done
if systemctl is-active --quiet "$SERVICE"; then
	echo "$SERVICE está corriendo (despliegue en curso); volvé a ejecutar cuando termine." >&2
	exit 1
fi

say() { printf '== %s\n' "$*"; }

# Copies $1 to $2 with mode $3 through a temp file in the same directory, so
# a reader never sees a half-written file.
put() {
	local tmp
	tmp=$(mktemp "$2.XXXXXX")
	install -o root -g root -m "$3" "$1" "$tmp"
	mv -f -- "$tmp" "$2"
}

cleanup_dropin() {
	if [ -e "$DROPIN" ]; then
		rm -f -- "$DROPIN"
		rmdir --ignore-fail-on-non-empty "$DROPIN_DIR" 2>/dev/null || true
		systemctl daemon-reload
	fi
}
trap cleanup_dropin EXIT

say "timer desactivado durante la instalación"
if systemctl cat "$TIMER" >/dev/null 2>&1; then
	systemctl disable --now "$TIMER"
fi

say "usuario $USER_NAME"
if id -u "$USER_NAME" >/dev/null 2>&1; then
	usermod -a -G upds,docker "$USER_NAME"
	echo "$USER_NAME ya existe; grupos upds y docker asegurados"
else
	useradd --system --gid upds --groups docker --home-dir "$HOME_DIR" \
		--shell /usr/sbin/nologin --comment "UPDS dev auto-deploy" "$USER_NAME"
	echo "creado $USER_NAME"
fi
install -d -o "$USER_NAME" -g upds -m 750 "$HOME_DIR"

say "comando y unidades"
put "$SRC/deploy/dev/upds-dev-autodesplegar" "$BIN" 755
put "$SRC/deploy/dev/$SERVICE" "$UNITS/$SERVICE" 644
put "$SRC/deploy/dev/$TIMER" "$UNITS/$TIMER" 644
systemctl daemon-reload

say "auditd"
if command -v augenrules >/dev/null; then
	install -o root -g root -m 640 "$SRC/deploy/dev/upds-dev.rules" /etc/audit/rules.d/upds-dev.rules
	augenrules --load >/dev/null
fi

say "revisión dentro del sandbox de $SERVICE (no despliega)"
install -d -m 755 "$DROPIN_DIR"
printf '[Service]\nExecStart=\nExecStart=%s --revisar\n' "$BIN" >"$DROPIN"
systemctl daemon-reload
ok=1
systemctl start "$SERVICE" || ok=0
id=$(systemctl show -p InvocationID --value "$SERVICE")
[ -z "$id" ] || journalctl --no-pager -o cat "_SYSTEMD_INVOCATION_ID=$id" || true
cleanup_dropin
if [ "$ok" != 1 ]; then
	echo "La revisión falló; el timer queda desactivado. Corregí lo indicado y volvé a ejecutar." >&2
	exit 1
fi

say "timer"
systemctl enable --now "$TIMER"
systemctl list-timers --no-pager "$TIMER"
say "listo (pausar: sudo systemctl disable --now $TIMER)"
